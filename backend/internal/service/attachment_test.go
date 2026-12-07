package service

import (
	"context"
	"errors"
	"testing"
	"uuid"

	"backend/internal/auth"
	"backend/internal/model"
)

type fakeAttachmentRepository struct {
	user  uuid.UUID
	page  int
	size  int
	items []model.Attachment
	total int64
	err   error
}

func (f *fakeAttachmentRepository) Create(context.Context, *model.Attachment) error {
	return nil
}

func (f *fakeAttachmentRepository) GetByID(context.Context, int64, uuid.UUID) (*model.Attachment, error) {
	return nil, errors.New("not implemented")
}

func (f *fakeAttachmentRepository) ListByMessageID(context.Context, int64, uuid.UUID) ([]model.Attachment, error) {
	return nil, nil
}

func (f *fakeAttachmentRepository) ListByUser(_ context.Context, user uuid.UUID, page, size int) ([]model.Attachment, int64, error) {
	f.user, f.page, f.size = user, page, size
	return f.items, f.total, f.err
}

func (f *fakeAttachmentRepository) Delete(context.Context, int64, uuid.UUID) error {
	return nil
}

func TestAttachmentServiceList(t *testing.T) {
	user := uuid.New()
	repo := &fakeAttachmentRepository{
		items: []model.Attachment{{ID: 1}, {ID: 2}, {ID: 3}},
		total: 45,
	}
	svc := &AttachmentService{repo: repo}
	ctx := auth.WithUser(context.Background(), &auth.Principal{Subject: user})

	resp, err := svc.List(ctx, 2, 20)
	if err != nil {
		t.Fatalf("List: %v", err)
	}

	if repo.user != user || repo.page != 2 || repo.size != 20 {
		t.Errorf("repo called with user=%v page=%d size=%d, want %v 2 20", repo.user, repo.page, repo.size, user)
	}
	if resp.Page != 2 || resp.Size != 20 {
		t.Errorf("page/size = %d/%d, want 2/20", resp.Page, resp.Size)
	}
	if resp.Total != 45 || resp.TotalPages != 3 || !resp.HasNext {
		t.Errorf("total=%d totalPages=%d hasNext=%v, want 45/3/true", resp.Total, resp.TotalPages, resp.HasNext)
	}
	if len(resp.Content) != 3 {
		t.Errorf("content length = %d, want 3", len(resp.Content))
	}
}

func TestAttachmentServiceListNormalizesPaging(t *testing.T) {
	ctx := auth.WithUser(context.Background(), &auth.Principal{Subject: uuid.New()})

	tests := []struct {
		page, size         int
		wantPage, wantSize int
	}{
		{page: 0, size: 0, wantPage: 1, wantSize: 20},
		{page: -3, size: 500, wantPage: 1, wantSize: 100},
	}
	for _, tt := range tests {
		repo := &fakeAttachmentRepository{}
		svc := &AttachmentService{repo: repo}
		resp, err := svc.List(ctx, tt.page, tt.size)
		if err != nil {
			t.Fatalf("List(%d, %d): %v", tt.page, tt.size, err)
		}
		if repo.page != tt.wantPage || repo.size != tt.wantSize {
			t.Errorf("List(%d, %d) called repo with %d/%d, want %d/%d",
				tt.page, tt.size, repo.page, repo.size, tt.wantPage, tt.wantSize)
		}
		if resp.Page != tt.wantPage || resp.Size != tt.wantSize {
			t.Errorf("List(%d, %d) returned page/size %d/%d, want %d/%d",
				tt.page, tt.size, resp.Page, resp.Size, tt.wantPage, tt.wantSize)
		}
	}
}

func TestAttachmentServiceListPropagatesRepositoryError(t *testing.T) {
	wantErr := errors.New("db unavailable")
	repo := &fakeAttachmentRepository{err: wantErr}
	svc := &AttachmentService{repo: repo}
	ctx := auth.WithUser(context.Background(), &auth.Principal{Subject: uuid.New()})

	if _, err := svc.List(ctx, 1, 20); !errors.Is(err, wantErr) {
		t.Fatalf("List error = %v, want %v", err, wantErr)
	}
}
