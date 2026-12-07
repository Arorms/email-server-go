package test

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"

	"github.com/resend/resend-go/v4"
)

const (
	apiKey        = "re_xxxxxxxx"
	webhookSecret = "whsec_xxxxxxxx"
)

type event struct {
	Type string `json:"type"`
	Data struct {
		EmailID string `json:"email_id"`
	} `json:"data"`
}

func main() {
	client := resend.NewClient(apiKey)

	http.HandleFunc("/webhooks/resend", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "read body", http.StatusBadRequest)
			return
		}

		// 验签：必须用原始 body，不能先 Unmarshal 再重新序列化
		err = client.Webhooks.Verify(&resend.VerifyWebhookOptions{
			Payload: string(body),
			Headers: resend.WebhookHeaders{
				Id:        r.Header.Get("svix-id"),
				Timestamp: r.Header.Get("svix-timestamp"),
				Signature: r.Header.Get("svix-signature"),
			},
			WebhookSecret: webhookSecret,
		})
		if err != nil {
			http.Error(w, "invalid signature", http.StatusBadRequest)
			return
		}

		var e event
		if err := json.Unmarshal(body, &e); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}

		// 只处理收信事件，其它事件（delivered/bounced 等）直接 200
		if e.Type != "email.received" {
			w.WriteHeader(http.StatusOK)
			return
		}

		email, err := client.Emails.Receiving.Get(e.Data.EmailID)
		if err != nil {
			log.Printf("fetch received email: %v", err)
			// 返回 5xx，让 Resend 重试
			http.Error(w, "retry", http.StatusInternalServerError)
			return
		}

		fmt.Printf("From:    %s\n", email.From)
		fmt.Printf("To:      %v\n", email.To)
		fmt.Printf("Subject: %s\n", email.Subject)
		fmt.Printf("Text:    %s\n", email.Text)

		// 这里替换成写 PostgreSQL / 保存原始 .eml
		w.WriteHeader(http.StatusOK)
	})

	log.Println("listening on :8080")
	log.Fatal(http.ListenAndServe(":8080", nil))
}
