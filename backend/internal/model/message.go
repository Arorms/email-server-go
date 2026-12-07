package model

import (
	"time"
	"uuid"

	"github.com/lib/pq"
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
	ID          int64       `gorm:"column:id;primaryKey;autoIncrement" json:"id"`
	UserUUID    uuid.UUID   `gorm:"column:user_uuid;type:uuid" json:"user_uuid"`
	ReceivedAt  time.Time   `gorm:"column:received_at" json:"received_at"`
	Seen        bool        `gorm:"column:seen" json:"seen"`
	MailboxType MailboxType `gorm:"column:mailbox_type" json:"mailbox_type"`
	Label       string      `gorm:"column:label" json:"label"`
	ResendID    string      `gorm:"column:resend_id" json:"resend_id"`

	// Email content
	FromName    string         `gorm:"column:from_name" json:"from_name"`
	FromAddr    string         `gorm:"column:from_addr" json:"from_addr"`
	To          pq.StringArray `gorm:"column:to_addrs;type:text[]" json:"to"`
	Subject     string         `gorm:"column:subject" json:"subject"`
	BCC         pq.StringArray `gorm:"column:bcc_addrs;type:text[]" json:"bcc"`
	CC          pq.StringArray `gorm:"column:cc_addrs;type:text[]" json:"cc"`
	ReplyTo     string         `gorm:"column:reply_to" json:"reply_to"`
	HTMLContent string         `gorm:"column:html_content" json:"html_content"`
	TextContent string         `gorm:"column:text_content" json:"text_content"`

	Attachments []Attachment `gorm:"-" json:"attachments"`
}

type MessageSummary struct {
	ID         int64     `gorm:"column:id" json:"id"`
	ReceivedAt time.Time `gorm:"column:received_at" json:"received_at"`
	Seen       bool      `gorm:"column:seen" json:"seen"`
	Label      string    `gorm:"column:label" json:"label"`
	FromName   string    `gorm:"column:from_name" json:"from_name"`
	FromAddr   string    `gorm:"column:from_addr" json:"from_addr"`
	To         string    `gorm:"column:to_addr" json:"to"`
	Subject    string    `gorm:"column:subject" json:"subject"`
}
