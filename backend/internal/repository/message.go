package repository

import (
	"backend/internal/model"
	"context"
	"uuid"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

//type IMessageRepository interface {
//	List()
//}

type MessageRepository struct {
	db *gorm.DB
}

func NewMessageRepository(db *gorm.DB) *MessageRepository {
	return &MessageRepository{db: db}
}

func (r *MessageRepository) Create(ctx context.Context, m *model.Message) error {
	return r.db.WithContext(ctx).
		Clauses(clause.OnConflict{DoNothing: true}).
		Create(m).Error
}

func (r *MessageRepository) ExistsByResendID(ctx context.Context, resendID string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&model.Message{}).
		Where("resend_id = ?", resendID).
		Count(&count).Error
	return count > 0, err
}

func (r *MessageRepository) List(ctx context.Context, page int, size int, userID uuid.UUID, mailboxType model.MailboxType) ([]model.MessageSummary, int64, error) {
	query := r.db.WithContext(ctx).Model(&model.Message{}).Table("message")

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var summaries []model.MessageSummary

	query.Select("id", "subject", "from_addr", "label", "received_at").
		Order("received_at DESC").
		Offset((page-1)*size).
		Where("user_id = ? AND mailbox_type = ?", userID, mailboxType).
		Limit(size)

	if err := query.Scan(&summaries).Error; err != nil {
		return nil, 0, err
	}

	return summaries, total, nil
}

//func (r *MessageRepository) Update(ctx context.Context, id int64, m *model.Message) error {
//
//}

func (r *MessageRepository) Delete(ctx context.Context, id int64) error {
	result := r.db.WithContext(ctx).Delete(&model.Message{}, id)
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	if result.Error != nil {
		return result.Error
	}
	return nil
}
