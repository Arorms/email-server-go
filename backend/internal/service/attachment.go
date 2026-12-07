package service

import (
	"backend/internal/auth"
	"backend/internal/model"
	"backend/internal/repository"
	"backend/internal/storage"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"mime"
	"time"
	"uuid"
)

type AttachmentService struct {
	repo        repository.IAttachmentRepository
	store       storage.ObjectStorage
	maxFileSize int64
}

func NewAttachmentService(repo repository.IAttachmentRepository, store storage.ObjectStorage, maxFileSize int64) *AttachmentService {
	return &AttachmentService{
		repo:        repo,
		store:       store,
		maxFileSize: maxFileSize,
	}
}

func (s *AttachmentService) Upload(ctx context.Context, filename string, contentType string, size int64, body io.ReadSeeker) (*model.Attachment, error) {
	principal, _ := auth.PrincipalFromContext(ctx)

	if size > s.maxFileSize {
		return nil, fmt.Errorf("file size too big")
	}

	hasher := sha256.New()

	if _, err := io.Copy(hasher, body); err != nil {
		return nil, err
	}

	if _, err := body.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}

	if mediaType, _, err := mime.ParseMediaType(contentType); err == nil {
		contentType = mediaType
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}

	objectID := uuid.New().String()
	storageKey := fmt.Sprintf("%s/%s", principal.Subject, objectID)

	if err := s.store.Put(ctx, storageKey, body, size, contentType); err != nil {
		return nil, err
	}

	attachment := &model.Attachment{
		UserUUID:       principal.Subject,
		Filename:       filename,
		ContentType:    contentType,
		SizeBytes:      size,
		ChecksumSHA256: hex.EncodeToString(hasher.Sum(nil)),
		StorageKey:     storageKey,
		CreatedAt:      time.Now().UTC(),
	}

	if err := s.repo.Create(ctx, attachment); err != nil {
		_ = s.store.Delete(context.WithoutCancel(ctx), storageKey)
		return nil, err
	}

	return attachment, nil

}

func (s *AttachmentService) Download(ctx context.Context, id int64) (*model.Attachment, io.ReadCloser, int64, error) {
	principal, _ := auth.PrincipalFromContext(ctx)

	attachment, err := s.repo.GetByID(ctx, id, principal.Subject)
	if err != nil {
		return nil, nil, 0, err
	}

	body, size, err := s.store.Get(ctx, attachment.StorageKey)
	if err != nil {
		return nil, nil, 0, err
	}
	return attachment, body, size, nil
}

func (s *AttachmentService) Delete(ctx context.Context, id int64) error {
	principal, _ := auth.PrincipalFromContext(ctx)

	attachment, err := s.repo.GetByID(ctx, id, principal.Subject)
	if err != nil {
		return err
	}

	// Delete the DB row first: a leftover MinIO object is an invisible orphan,
	// but a row pointing at a missing object would break downloads.
	if err := s.repo.Delete(ctx, id, principal.Subject); err != nil {
		return err
	}

	if err := s.store.Delete(context.WithoutCancel(ctx), attachment.StorageKey); err != nil {
		log.Printf("delete attachment object %s: %v", attachment.StorageKey, err)
	}
	return nil
}

func (s *AttachmentService) List(ctx context.Context, page, size int) (PageResponse[model.Attachment], error) {
	principal, _ := auth.PrincipalFromContext(ctx)

	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = 20
	}
	if size > 100 {
		size = 100
	}

	attachments, total, err := s.repo.ListByUser(ctx, principal.Subject, page, size)
	if err != nil {
		return PageResponse[model.Attachment]{}, err
	}

	totalPages := int((total + int64(size) - 1) / int64(size))

	return PageResponse[model.Attachment]{
		Content:    attachments,
		Total:      total,
		Size:       size,
		Page:       page,
		TotalPages: totalPages,
		HasNext:    page < totalPages,
	}, nil
}

func (s *AttachmentService) ListByMessage(ctx context.Context, messageID int64) ([]model.Attachment, error) {
	principal, _ := auth.PrincipalFromContext(ctx)
	return s.repo.ListByMessageID(ctx, messageID, principal.Subject)
}

//func (s *AttachmentService)
