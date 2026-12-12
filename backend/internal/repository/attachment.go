package repository

import (
	"backend/internal/model"
	"context"
	"uuid"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type IAttachmentRepository interface {
	Create(ctx context.Context, attachment *model.Attachment) error
	GetByID(ctx context.Context, id int64, userUUID uuid.UUID) (*model.Attachment, error)
	ListByMessageID(ctx context.Context, messageID int64, userUUID uuid.UUID) ([]model.Attachment, error)
	ListByUser(ctx context.Context, userUUID uuid.UUID, page, size int) ([]model.Attachment, int64, error)
	BindToMessage(ctx context.Context, messageID int64, ids []int64, userUUID uuid.UUID) error
	Delete(ctx context.Context, id int64, userUUID uuid.UUID) error
}

type AttachmentRepository struct {
	db *gorm.DB
}

var _ IAttachmentRepository = (*AttachmentRepository)(nil)

func NewAttachmentRepository(db *gorm.DB) *AttachmentRepository {
	return &AttachmentRepository{
		db: db,
	}
}

func (r *AttachmentRepository) Create(ctx context.Context, attachment *model.Attachment) error {
	return r.db.WithContext(ctx).Create(attachment).Error
}

func (r *AttachmentRepository) GetByID(ctx context.Context, id int64, userUUID uuid.UUID) (*model.Attachment, error) {
	var attachment model.Attachment
	if err := r.db.WithContext(ctx).
		Where("id = ? AND user_uuid = ?", id, userUUID).
		First(&attachment).Error; err != nil {
		return nil, err
	}
	return &attachment, nil
}

func (r *AttachmentRepository) ListByMessageID(ctx context.Context, messageID int64, userUUID uuid.UUID) ([]model.Attachment, error) {
	var attachments []model.Attachment
	err := r.db.WithContext(ctx).
		Table("message_attachments ma").
		Select("a.*").
		Joins("JOIN attachments a ON a.id = ma.attachment_id").
		Where("ma.message_id = ? AND a.user_uuid = ?", messageID, userUUID).
		Order("ma.attachment_id").
		Find(&attachments).Error
	return attachments, err
}

func (r *AttachmentRepository) ListByUser(ctx context.Context, userUUID uuid.UUID, page, size int) ([]model.Attachment, int64, error) {
	query := r.db.WithContext(ctx).
		Model(&model.Attachment{}).
		Where("user_uuid = ?", userUUID)

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var attachments []model.Attachment
	if err := query.
		Order("created_at DESC, id DESC").
		Offset((page - 1) * size).
		Limit(size).
		Find(&attachments).Error; err != nil {
		return nil, 0, err
	}

	return attachments, total, nil
}

// BindToMessage inserts join rows linking a message to already-uploaded attachments.
// The user_uuid guard keeps one user from linking another user's files. Bindings are
// idempotent: re-sending with the same files does not fail on the composite PK.
func (r *AttachmentRepository) BindToMessage(ctx context.Context, messageID int64, ids []int64, userUUID uuid.UUID) error {
	var owned []int64
	if err := r.db.WithContext(ctx).
		Model(&model.Attachment{}).
		Where("id IN ? AND user_uuid = ?", ids, userUUID).
		Pluck("id", &owned).Error; err != nil {
		return err
	}
	if len(owned) == 0 {
		return nil
	}

	rows := make([]model.MessageAttachment, 0, len(owned))
	for _, id := range owned {
		rows = append(rows, model.MessageAttachment{MessageID: messageID, AttachmentID: id})
	}
	return r.db.WithContext(ctx).
		Clauses(clause.OnConflict{DoNothing: true}).
		Create(&rows).Error
}

func (r *AttachmentRepository) Delete(ctx context.Context, id int64, userUUID uuid.UUID) error {
	result := r.db.WithContext(ctx).
		Where("id = ? AND user_uuid = ?", id, userUUID).
		Delete(&model.Attachment{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
