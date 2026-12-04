package service

import (
	"backend/internal/auth"
	"backend/internal/model"
	"backend/internal/repository"
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/resend/resend-go/v4"
	"gorm.io/gorm"
)

type MessageService struct {
	messageRepo *repository.MessageRepository
	userRepo    *repository.UserRepository
	client      *resend.Client
}

func NewMessageService(messageRepo *repository.MessageRepository, userRepo *repository.UserRepository, client *resend.Client) *MessageService {
	return &MessageService{
		messageRepo: messageRepo,
		userRepo:    userRepo,
		client:      client,
	}
}

// TODO(api): add snake_case json tags. encoding/json matches field names case-insensitively, so
// "to" and "html" decode, but "reply_to" does not populate ReplyTo.
type MessageSendReq struct {
	To      []string
	CC      []string
	BCC     []string
	Subject string
	Text    string
	HTML    string
	ReplyTo []string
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

// TODO(api): return the persisted message ID (and Resend ID) so the handler can return it to the
// client, and store In-Reply-To/References from the request for reply threading.
func (s *MessageService) Send(ctx context.Context, req MessageSendReq) error {
	principal, _ := auth.PrincipalFromContext(ctx)
	// TODO(config): read the mail domain from config instead of hard-coding it.
	fromAddr := principal.Username + "@arorms.cn"
	resp, err := s.client.Emails.SendWithContext(ctx, &resend.SendEmailRequest{
		From:    fromAddr,
		To:      req.To,
		Cc:      req.CC,
		Bcc:     req.BCC,
		Subject: req.Subject,
		Text:    req.Text,
		Html:    req.HTML,
		ReplyTo: strings.Join(req.ReplyTo, ", "),
	})
	if err != nil {
		return err
	}

	err = s.messageRepo.Create(ctx, &model.Message{
		UserUUID:    principal.Subject,
		ReceivedAt:  time.Now().UTC(),
		MailboxType: model.MailboxTypeSent,
		From:        fromAddr,
		To:          req.To,
		CC:          req.CC,
		BCC:         req.BCC,
		Subject:     req.Subject,
		TextContent: req.Text,
		HTMLContent: req.HTML,
		ReplyTo:     req.ReplyTo,
		ResendID:    resp.Id,
	})
	if err != nil {
		return err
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
			From:        email.From,
			To:          email.To,
			CC:          email.Cc,
			BCC:         bcc,
			Subject:     email.Subject,
			TextContent: email.Text,
			HTMLContent: email.Html,
			ReplyTo:     email.ReplyTo,
			ResendID:    resendID,
		}); err != nil {
			return err
		}
	}
	return nil
}
