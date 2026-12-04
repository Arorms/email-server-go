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
	From        string         `gorm:"column:from_addr" json:"from"`
	To          pq.StringArray `gorm:"column:to_addrs;type:text[]" json:"to"`
	Subject     string         `gorm:"column:subject" json:"subject"`
	BCC         pq.StringArray `gorm:"column:bcc_addrs;type:text[]" json:"bcc"`
	CC          pq.StringArray `gorm:"column:cc_addrs;type:text[]" json:"cc"`
	ReplyTo     pq.StringArray `gorm:"column:reply_to_addrs;type:text[]" json:"reply_to"`
	HTMLContent string         `gorm:"column:html_content" json:"html_content"`
	TextContent string         `gorm:"column:text_content" json:"text_content"`

	// TODO(api): add attachment metadata (or a separate Attachment model/table), reply-threading
	// fields (in_reply_to, references), and a starred flag if the GUI exposes stars. The client
	// needs these to render attachments, group conversations and show a starred view.
}

type MessageSummary struct {
	ID         int64     `gorm:"column:id" json:"id"`
	ReceivedAt time.Time `gorm:"column:received_at" json:"received_at"`
	Seen       bool      `gorm:"column:seen" json:"seen"`
	Label      string    `gorm:"column:label" json:"label"`
	From       string    `gorm:"column:from_addr" json:"from"`
	To         string    `gorm:"column:to_addr" json:"to"`
	Subject    string    `gorm:"column:subject" json:"subject"`
}
