package repository

import (
	"backend/internal/model"
	"context"
	"uuid"

	"gorm.io/gorm"
)

type UserRepository struct {
	db *gorm.DB
}

func NewUserRepository(db *gorm.DB) *UserRepository {
	return &UserRepository{
		db: db,
	}
}

func (r *UserRepository) Register(ctx context.Context, user model.User) error {
	err := r.db.WithContext(ctx).Create(&user).Error
	if err != nil {
		return err
	}
	return nil
}

func (r *UserRepository) ExistsByUUID(ctx context.Context, uuid uuid.UUID) (bool, error) {
	var cnt int64
	err := r.db.WithContext(ctx).Model(&model.User{}).
		Where("uuid = ?", uuid).
		Count(&cnt).Error
	return cnt > 0, err
}

func (r *UserRepository) UUIDByAddress(ctx context.Context, address string) (uuid.UUID, error) {
	var ret uuid.UUID

	err := r.db.WithContext(ctx).
		Select("uuid").
		Where("email = ?", address).
		First(&ret).Error

	//// Skip non-exists user
	//if errors.Is(err, gorm.ErrRecordNotFound) {
	//	return uuid.UUID{}, nil
	//}

	if err != nil {
		return uuid.UUID{}, err
	}
	return ret, nil
}
