package model

import (
	"time"
	"uuid"
)

type Attachment struct {
	ID       int64     `gorm:"column:id;primaryKey;autoIncrement" json:"id"`
	UserUUID uuid.UUID `gorm:"column:user_uuid;type:uuid" json:"user_uuid"`

	ResendEmailID      string `gorm:"column:resend_email_id" json:"resend_email_id"`
	ResendAttachmentID string `gorm:"column:resend_attachment_id" json:"resend_attachment_id"`

	Filename       string `gorm:"column:filename" json:"filename"`
	ContentType    string `gorm:"column:content_type" json:"content_type"`
	SizeBytes      int64  `gorm:"column:size_bytes" json:"size_bytes"`
	ChecksumSHA256 string `gorm:"column:checksum_sha256" json:"checksum_sha256"`
	StorageKey     string `gorm:"column:storage_key" json:"storage_key"`

	ContentID string `gorm:"column:content_id" json:"content_id"`
	//Disposition string
	CreatedAt time.Time `gorm:"column:created_at" json:"created_at"`
}

// MessageAttachment links a message to an attachment. Files can be reused across
// several sends, so the relation is many-to-many, not a column on Attachment.
type MessageAttachment struct {
	MessageID    int64     `gorm:"column:message_id;primaryKey" json:"message_id"`
	AttachmentID int64     `gorm:"column:attachment_id;primaryKey" json:"attachment_id"`
	CreatedAt    time.Time `gorm:"column:created_at" json:"created_at"`
}
