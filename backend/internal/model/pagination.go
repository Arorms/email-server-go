package model

type PageRequest struct {
	Page int `json:"page"`
	Size int `json:"size"`
}

type PageResponse[T any] struct {
	Content    []T   `json:"content"`
	Total      int64 `json:"total"`
	Limit      int   `json:"limit"`
	Offset     int   `json:"offset"`
	TotalPages int   `json:"totalPages"`
	HasNext    bool  `json:"hasNext"`
}
