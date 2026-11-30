package service

import (
	"backend/internal/model"
	"backend/internal/repository"
	"context"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/resend/resend-go/v4"
)

type MessageService struct {
	repo   *repository.MessageRepository
	client *resend.Client
}

func NewMessageService(repo *repository.MessageRepository, client *resend.Client) *MessageService {
	return &MessageService{repo: repo, client: client}
}

type MessageSendReq struct {
	To      []string
	CC      []string
	BCC     []string
	Subject string
	Text    string
	HTML    string
	ReplyTo string
}

func (s *MessageService) Send(ctx context.Context, req MessageSendReq) error {
	resp, err := s.client.Emails.SendWithContext(ctx, &resend.SendEmailRequest{
		From:    "no-reply@arorms.cn",
		To:      req.To,
		Cc:      req.CC,
		Bcc:     req.BCC,
		Subject: req.Subject,
		Text:    req.Text,
		Html:    req.HTML,
		ReplyTo: req.ReplyTo,
	})
	if err != nil {
		return err
	}

	err = s.repo.Create(ctx, &model.Message{
		UserID:      uuid.MustParse("00000000-0000-0000-0000-000000000000"),
		ReceivedAt:  time.Now().UTC(),
		MailboxType: model.MailboxTypeSent,
		From:        "no-reply@arorms.cn",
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

//func (s *MessageService) SaveDraft(req *MessageSendReq) error {
//
//}

func (s *MessageService) HandleReceived(ctx context.Context, resendID string) error {
	exists, err := s.repo.ExistsByResendID(ctx, resendID)
	if err != nil {
		return fmt.Errorf("failed to check if record exists: %w", err)
	}
	if exists {
		return nil
	}

	email, err := s.client.Emails.Receiving.GetWithContext(ctx, resendID)
	if err != nil {
		return fmt.Errorf("failed to get email: %w", err)
	}

	receivedAt := time.Now().UTC()
	if t, err := time.Parse(time.RFC3339, email.CreatedAt); err == nil {
		receivedAt = t
	}

	return s.repo.Create(ctx, &model.Message{
		UserID:      uuid.MustParse("00000000-0000-0000-0000-000000000000"),
		ReceivedAt:  receivedAt,
		MailboxType: model.MailboxTypeInbox,
		From:        email.From,
		To:          email.To,
		CC:          email.Cc,
		BCC:         email.Bcc,
		Subject:     email.Subject,
		TextContent: email.Text,
		HTMLContent: email.Html,
		ReplyTo:     strings.Join(email.ReplyTo, ", "),
		ResendID:    resendID,
	})
}
