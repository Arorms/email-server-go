package service

type PageRequest struct {
	Page int `json:"page"`
	Size int `json:"size"`
}

type PageResponse[T any] struct {
	Content    []T   `json:"content"`
	Total      int64 `json:"total"`
	Size       int   `json:"size"`
	Page       int   `json:"page"`
	TotalPages int   `json:"totalPages"`
	HasNext    bool  `json:"hasNext"`
}
