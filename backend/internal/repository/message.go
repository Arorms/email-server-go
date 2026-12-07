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

func (r *MessageRepository) List(ctx context.Context, page int, size int, userUUID uuid.UUID, mailboxType model.MailboxType) ([]model.MessageSummary, int64, error) {
	query := r.db.WithContext(ctx).
		Model(&model.Message{}).
		Table("messages").
		Where("user_uuid = ? AND mailbox_type = ?", userUUID, mailboxType)

	// Get total number
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	// Get data
	var summaries []model.MessageSummary
	if err := query.Select("id", "subject", "from_name", "from_addr", "array_to_string(to_addrs, ', ') AS to_addr", "label", "received_at", "seen").
		Order("received_at DESC").
		Offset((page - 1) * size).
		Limit(size).
		Scan(&summaries).Error; err != nil {
		return nil, 0, err
	}

	return summaries, total, nil
}

func (r *MessageRepository) GetByID(ctx context.Context, id int64, userUUID uuid.UUID) (*model.Message, error) {
	var message model.Message
	if err := r.db.WithContext(ctx).
		Where("id = ? AND user_uuid = ?", id, userUUID).
		First(&message).Error; err != nil {
		return nil, err
	}
	return &message, nil
}

// TODO(api): add SetSeen(ctx, id, userUUID, seen bool) so read state is two-way. Keep this
// method for the existing route or replace it once the handler accepts a body.
func (r *MessageRepository) MarkSeen(ctx context.Context, id int64, userUUID uuid.UUID) error {
	result := r.db.WithContext(ctx).
		Model(&model.Message{}).
		Where("id = ? AND user_uuid = ?", id, userUUID).
		Update("seen", true)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

// TODO(api): scope delete by user_uuid before exposing it over HTTP; the primary key alone would
// let any authenticated user remove another user's row. Also check result.Error before
// RowsAffected so a database failure is not reported as not-found.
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

// TODO(api): add the queries behind the missing handlers:
//   - SetSeen / UnreadCounts for two-way read state and sidebar badges
//   - UpdateMailbox (or Trash/Restore/Archive/Move) for moving rows between mailbox types
//   - SetStarred / SetLabel if the GUI exposes star and folders
//   - Search for subject/from/body search
//   - a draft upsert that does not call Resend
