package repository

import (
	"backend/internal/model"
	"context"

	"gorm.io/gorm"
)

type IMessageRepository interface {
	List()
}

type MessageRepository struct {
	db *gorm.DB
}

func NewMessageRepository(db *gorm.DB) *MessageRepository {
	return &MessageRepository{db: db}
}

func (r *MessageRepository) List(ctx context.Context, page int, size int, mailboxType model.MailboxType) ([]model.MessageSummary, int64, error) {
	query := r.db.WithContext(ctx).Model(&model.Message{}).Table("message")

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var summaries []model.MessageSummary

	query.Select("id", ).
		Order("received_at desc").
		Offset((page - 1) * size).
		Limit(size)

	if err := query.Scan(&summaries).Error; err != nil {
		return nil, 0, err
	}

	return summaries, total, nil
}
