package model

import (
	"time"
	"uuid"
)

type MailboxType string

const (
	MailboxTypeInbox   MailboxType = "INBOX"
	MailboxTypeTrash   MailboxType = "TRASH"
	MailboxTypeSent    MailboxType = "SENT"
	MailboxTypeDraft   MailboxType = "DRAFT"
	MailboxTypeArchive MailboxType = "ARCHIVE"
)

type Message struct {
	// Server meta
	ID          string `json:"id"`
	UserID      uuid.UUID
	ReceivedAt  time.Time
	Seen        bool
	MailboxType MailboxType
	Label       string

	// Email content
	From        string   `json:"from"`
	To          []string `json:"to"`
	Subject     string   `json:"subject"`
	BCC         []string `json:"bcc"`
	CC          []string `json:"cc"`
	ReplyTo     string   `json:"reply_to"`
	HtmlContent string   `json:"html_content"`
	TextContent string   `json:"text_content"`
}

type MessageSummary struct {
	ID         string `json:"id"`
	ReceivedAt time.Time
	Seen       bool
	Label      string
	From       string `json:"from"`
	Subject    string `json:"subject"`
}
