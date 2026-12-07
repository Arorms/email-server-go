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

func (s *MessageService) Send(ctx context.Context, req MessageSendReq) error {
	principal, _ := auth.PrincipalFromContext(ctx)

	fromAddr := principal.Username + "@arorms.cn"
	fromName := strings.TrimSpace(principal.Name)

	from := fromAddr
	if fromName != "" {
		from = (&mail.Address{Name: fromName, Address: fromAddr}).String()
	}

	if len(req.AttachmentIDs) > s.cfg.MaxFileCount {
		return ErrTooManyAttachments
	}
	var (
		attachments []*resend.Attachment
		totalSize   int64
	)
	seen := make(map[int64]struct{}, len(req.AttachmentIDs))
	for _, id := range req.AttachmentIDs {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}

		a, body, _, err := s.attachmentSvc.Download(ctx, id)
		if err != nil {
			return err
		}
		totalSize += a.SizeBytes
		if totalSize > int64(s.cfg.MaxTotalFileSize) {
			_ = body.Close()
			return ErrAttachmentsTooLarge
		}
		content, err := io.ReadAll(body)
		_ = body.Close()
		if err != nil {
			return err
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
		return err
	}

	// The email is already delivered at this point. Persist the SENT row with an
	// uncancellable context; if it still fails, log the resend id for manual
	// reconciliation but report success — a reported failure would make the
	// client resend and duplicate the email.
	if err := s.messageRepo.Create(context.WithoutCancel(ctx), &model.Message{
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
	}); err != nil {
		log.Printf("sent email %s but failed to persist the sent row: %v", resp.Id, err)
	}
	return nil
}

// TODO(api): implement draft persistence: create and update DRAFT rows without calling Resend,
// and add the matching handler routes. The drafts mailbox stays empty until this exists.
//func (s *MessageService) SaveDraft(req *MessageSendReq) error {
//
//}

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

	// TODO(api): persist attachments and raw MIME/thread headers (In-Reply-To, References) here.
	// The Message model has no attachment or threading fields yet.
	receivedAt := time.Now().UTC()
	if t, err := time.Parse(time.RFC3339, email.CreatedAt); err == nil {
		receivedAt = t
	}

	totalRecipients := len(email.To) + len(email.Cc) + len(email.Bcc)
	if totalRecipients == 0 {
		return nil
	}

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

		if err := s.messageRepo.Create(ctx, &model.Message{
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
		}); err != nil {
			return err
		}
	}
	return nil
}
