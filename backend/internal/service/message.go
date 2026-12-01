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

type MessageSendReq struct {
	To      []string
	CC      []string
	BCC     []string
	Subject string
	Text    string
	HTML    string
	ReplyTo []string
}

func (s *MessageService) Send(ctx context.Context, req MessageSendReq) error {
	principal, _ := auth.PrincipalFromContext(ctx)
	resp, err := s.client.Emails.SendWithContext(ctx, &resend.SendEmailRequest{
		From:    principal.Username + "@arorms.cn",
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
	//exists, err := s.repo.ExistsByResendID(ctx, resendID)
	//if err != nil {
	//	return fmt.Errorf("failed to check if record exists: %w", err)
	//}
	//if exists {
	//	return nil
	//}

	email, err := s.client.Emails.Receiving.GetWithContext(ctx, resendID)
	if err != nil {
		return fmt.Errorf("failed to get email: %w", err)
	}

	receivedAt := time.Now().UTC()
	if t, err := time.Parse(time.RFC3339, email.CreatedAt); err == nil {
		receivedAt = t
	}

	for _, addr := range email.To {
		userUUID, err := s.userRepo.UUIDByAddress(ctx, addr)
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				log.Printf("skip non-exists user: %s", addr)
				continue
			}
			return fmt.Errorf("failed to get user UUID by address: %w", err)
		}
		if err := s.messageRepo.Create(ctx, &model.Message{
			UserUUID:    userUUID,
			ReceivedAt:  receivedAt,
			MailboxType: model.MailboxTypeInbox,
			From:        email.From,
			To:          email.To,
			CC:          email.Cc,
			BCC:         email.Bcc,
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
