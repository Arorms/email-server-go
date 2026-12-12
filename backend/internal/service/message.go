package service

import (
	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/model"
	"backend/internal/repository"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/resend/resend-go/v4"
	"gorm.io/gorm"
)

type MessageService struct {
	messageRepo   *repository.MessageRepository
	userRepo      *repository.UserRepository
	client        *resend.Client
	attachmentSvc *AttachmentService
	cfg           config.EmailConfig
}

func NewMessageService(messageRepo *repository.MessageRepository, userRepo *repository.UserRepository, client *resend.Client, attachmentSvc *AttachmentService, cfg config.EmailConfig) *MessageService {
	return &MessageService{
		messageRepo:   messageRepo,
		userRepo:      userRepo,
		client:        client,
		attachmentSvc: attachmentSvc,
		cfg:           cfg,
	}
}

var (
	ErrTooManyAttachments  = errors.New("too many attachments")
	ErrAttachmentsTooLarge = errors.New("attachments too large")
)

type MessageSendReq struct {
	To            []string `json:"to"`
	CC            []string `json:"cc"`
	BCC           []string `json:"bcc"`
	Subject       string   `json:"subject"`
	Text          string   `json:"text"`
	HTML          string   `json:"html"`
	ReplyTo       string   `json:"reply_to"`
	AttachmentIDs []int64  `json:"attachment_ids"`
}

func (s *MessageService) List(ctx context.Context, page int, size int, mailboxType model.MailboxType) (PageResponse[model.MessageSummary], error) {
	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = 20
	}
	if size > 100 {
		size = 100
	}

	principal, _ := auth.PrincipalFromContext(ctx)
	summaries, total, err := s.messageRepo.List(ctx, page, size, principal.Subject, mailboxType)
	if err != nil {
		return PageResponse[model.MessageSummary]{}, err
	}

	totalPages := int((total + int64(size) - 1) / int64(size))

	return PageResponse[model.MessageSummary]{
		Content:    summaries,
		Page:       page,
		Size:       size,
		Total:      total,
		TotalPages: totalPages,
		HasNext:    page < totalPages,
	}, nil

}

func (s *MessageService) GetByID(ctx context.Context, id int64) (*model.Message, error) {
	principal, _ := auth.PrincipalFromContext(ctx)
	message, err := s.messageRepo.GetByID(ctx, id, principal.Subject)
	if err != nil {
		return nil, err
	}
	attachments, err := s.attachmentSvc.ListByMessage(ctx, id)
	if err != nil {
		return nil, err
	}
	message.Attachments = attachments
	return message, nil
}

func (s *MessageService) MarkSeen(ctx context.Context, id int64) error {
	principal, _ := auth.PrincipalFromContext(ctx)
	err := s.messageRepo.MarkSeen(ctx, id, principal.Subject)
	if err != nil {
		return err
	}
	return nil
}

// Send delivers the email via Resend and persists the SENT row.
// It returns the persisted row so the client can select or patch it without
// refetching the mailbox; nil (with nil error) means the email went out but the
// row could not be persisted — the client falls back to refetching.
func (s *MessageService) Send(ctx context.Context, req MessageSendReq) (*model.Message, error) {
	principal, _ := auth.PrincipalFromContext(ctx)

	fromAddr := principal.Username + "@arorms.cn"
	fromName := strings.TrimSpace(principal.Name)

	from := fromAddr
	if fromName != "" {
		from = (&mail.Address{Name: fromName, Address: fromAddr}).String()
	}

	if len(req.AttachmentIDs) > s.cfg.MaxFileCount {
		return nil, ErrTooManyAttachments
	}
	var (
		attachments []*resend.Attachment
		totalSize   int64
	)
	for _, id := range req.AttachmentIDs {
		a, body, _, err := s.attachmentSvc.Download(ctx, id)
		if err != nil {
			return nil, err
		}
		totalSize += a.SizeBytes
		if totalSize > int64(s.cfg.MaxTotalFileSize) {
			_ = body.Close()
			return nil, ErrAttachmentsTooLarge
		}
		content, err := io.ReadAll(body)
		_ = body.Close()
		if err != nil {
			return nil, err
		}
		attachments = append(attachments, &resend.Attachment{
			Content:     content,
			Filename:    a.Filename,
			ContentType: a.ContentType,
		})
	}

	resp, err := s.client.Emails.SendWithContext(ctx, &resend.SendEmailRequest{
		From:        from,
		To:          req.To,
		Cc:          req.CC,
		Bcc:         req.BCC,
		Subject:     req.Subject,
		Text:        req.Text,
		Html:        req.HTML,
		ReplyTo:     req.ReplyTo,
		Attachments: attachments,
	})
	if err != nil {
		return nil, err
	}

	// The email is already delivered at this point. Persist the SENT row with an
	// uncancellable context; if it still fails, log the resend id for manual
	// reconciliation but report success — a reported failure would make the
	// client resend and duplicate the email.
	persistCtx := context.WithoutCancel(ctx)
	sent := &model.Message{
		UserUUID:    principal.Subject,
		ReceivedAt:  time.Now().UTC(),
		MailboxType: model.MailboxTypeSent,
		FromName:    fromName,
		FromAddr:    fromAddr,
		To:          req.To,
		CC:          req.CC,
		BCC:         req.BCC,
		Subject:     req.Subject,
		TextContent: req.Text,
		HTMLContent: req.HTML,
		Seen:        true,
		ReplyTo:     req.ReplyTo,
		ResendID:    resp.Id,
	}
	if err := s.messageRepo.Create(persistCtx, sent); err != nil {
		log.Printf("sent email %s but failed to persist the sent row: %v", resp.Id, err)
		return nil, nil
	}

	if sent.ID > 0 && len(req.AttachmentIDs) > 0 {
		if err := s.attachmentSvc.BindToMessage(persistCtx, sent.ID, req.AttachmentIDs, principal.Subject); err != nil {
			// Same reconciliation rule as above: the email is out, so log rather than fail.
			log.Printf("sent email %s but failed to bind %d attachment(s) to the sent row: %v", resp.Id, len(req.AttachmentIDs), err)
		}
	}
	return sent, nil
}

// Move sets the mailbox of a batch of messages (single = one-element ids).
// Intent mapping — delete → TRASH, archive → ARCHIVE, restore → INBOX — is the
// client's job; here it is one uniform column update scoped to the caller.
func (s *MessageService) Move(ctx context.Context, ids []int64, mailboxType model.MailboxType) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	principal, _ := auth.PrincipalFromContext(ctx)
	return s.messageRepo.UpdateMailbox(ctx, ids, principal.Subject, mailboxType)
}

// DeleteFromTrash permanently deletes messages, but only rows sitting in TRASH
// match. The caller reports the count so the client can reconcile its selection.
func (s *MessageService) DeleteFromTrash(ctx context.Context, ids []int64) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	principal, _ := auth.PrincipalFromContext(ctx)
	return s.messageRepo.DeleteFromTrash(ctx, ids, principal.Subject)
}

// TODO(api): implement draft persistence: create and update DRAFT rows without calling Resend,
// and add the matching handler routes. The drafts mailbox stays empty until this exists.
//func (s *MessageService) SaveDraft(req *MessageSendReq) error {
//
//}

type receivedFile struct {
	info FileUploadInfo
	body []byte
}

func (s *MessageService) fetchReceivedAttachments(ctx context.Context, email *resend.ReceivedEmail) ([]receivedFile) {
	if len(email.Attachments) == 0 {
		return nil
	}

	limit := int64(s.cfg.MaxFileSize)
	files := make([]receivedFile, 0, len(email.Attachments))
	for _, a := range email.Attachments {
		fetched, err := s.client.Emails.Receiving.GetAttachmentWithContext(ctx, email.Id, a.Id)
		if err != nil {
			log.Printf("failed to fetch attachment %s: %v", a.Id, err)
			continue
		}
		body, err := downloadBody(ctx, fetched.DownloadUrl, limit)
		if err != nil {
			log.Printf("failed to fetch attachment %s: %v", a.Id, err)
			continue
		}
		files = append(files, receivedFile{
			info: FileUploadInfo{
				Filename: a.Filename,
				ContentType: a.ContentType,
				SizeBytes: int64(len(body)),
				ResendEmailID: email.Id,
				ResendAttachmentID: a.Id,
				ContentID: a.ContentId,
			},
			body: body,
		})
	}
	return files
}

var downloadHTTPClient = &http.Client{
	Timeout: 30 * time.Second,
}

func downloadBody(ctx context.Context, url string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := downloadHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("unexpected status: %s", resp.Status)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > limit {
		return nil, fmt.Errorf("file size too big")
	}
	return body, nil
}

func (s *MessageService) HandleReceived(ctx context.Context, resendID string) error {

	email, err := s.client.Emails.Receiving.GetWithContext(ctx, resendID)
	if err != nil {
		return fmt.Errorf("failed to get email: %w", err)
	}

	fromName := ""
	fromAddr := email.From
	if addr, err := mail.ParseAddress(email.Headers["from"]); err == nil {
		fromName, fromAddr = addr.Name, addr.Address
	}

	receivedAt := time.Now().UTC()
	if t, err := time.Parse(time.RFC3339, email.CreatedAt); err == nil {
		receivedAt = t
	}

	totalRecipients := len(email.To) + len(email.Cc) + len(email.Bcc)
	if totalRecipients == 0 {
		return nil
	}

	// Downloaded only after the early return above: no registered recipients
	// means the bodies would never be ingested.
	attachments := s.fetchReceivedAttachments(ctx, email)

	seen := make(map[string]struct{}, totalRecipients)
	bccSet := make(map[string]struct{}, len(email.Bcc))
	for _, addr := range email.Bcc {
		bccSet[addr] = struct{}{}
	}

	recipients := make([]string, 0, totalRecipients)
	for _, list := range [][]string{email.To, email.Cc, email.Bcc} {
		for _, addr := range list {
			if _, ok := seen[addr]; ok {
				continue
			}
			seen[addr] = struct{}{}
			recipients = append(recipients, addr)
		}
	}

	for _, addr := range recipients {
		userUUID, err := s.userRepo.UUIDByAddress(ctx, addr)
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				log.Printf("skip non-exists user: %s", addr)
				continue
			}
			return fmt.Errorf("failed to get user UUID by address: %w", err)
		}

		var bcc []string
		if _, isBCC := bccSet[addr]; isBCC {
			bcc = []string{addr}
		}

		message := &model.Message{
			UserUUID:    userUUID,
			ReceivedAt:  receivedAt,
			MailboxType: model.MailboxTypeInbox,
			FromName:    fromName,
			FromAddr:    fromAddr,
			To:          email.To,
			CC:          email.Cc,
			BCC:         bcc,
			Subject:     email.Subject,
			TextContent: email.Text,
			HTMLContent: email.Html,
			ReplyTo:     strings.Join(email.ReplyTo, ", "),
			ResendID:    resendID,
		}

		if err := s.messageRepo.Create(ctx, message); err != nil {
			return err
		}
		// (resend_id, user_uuid) unique + OnConflict{DoNothing}: a retried
		// webhook skips the insert and leaves ID 0 — the first attempt already
		// ingested this recipient's attachments.
		if message.ID == 0 {
			continue
		}

		attachmentIDs := make([]int64, 0, len(attachments))
		for _, att := range attachments {
			row, err := s.attachmentSvc.Receive(ctx, userUUID, att.info, att.body)
			if err != nil {
				log.Printf("received email %s: ingest attachment %q for %s: %v", resendID, att.info.Filename, addr, err)
				continue
			}
			attachmentIDs = append(attachmentIDs, row.ID)
		}
		if len(attachmentIDs) > 0 {
			if err := s.attachmentSvc.BindToMessage(ctx, message.ID, attachmentIDs, userUUID); err != nil {
				log.Printf("failed to bind to message attachments: %v", err)
			}
		}
	}
	return nil
}
