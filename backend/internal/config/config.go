package config

import (
	"fmt"

	"github.com/jinzhu/configor"
)

type Configs struct {
	Server ServerConfig   `yaml:"server"`
	DB     DatabaseConfig `yaml:"database"`
	CORS   CORSConfig     `yaml:"cors"`
	Resend ResendConfig   `yaml:"resend"`
	OIDC   OIDCConfig     `yaml:"oidc"`
	MinIO  MinIOConfig    `yaml:"minio"`
	Email  EmailConfig    `yaml:"email"`
}

type ServerConfig struct {
	Port int `yaml:"port" default:"8080"`
	// Timezone is the zone dates are displayed in, e.g. Asia/Shanghai. Empty
	// means UTC, so the host's clock never shifts what a reader sees.
	Timezone string `yaml:"timezone" default:"Asia/Shanghai"`
}

type DatabaseConfig struct {
	Host     string `yaml:"host" default:"localhost"`
	Port     int    `yaml:"port" default:"5432"`
	Username string `yaml:"username"`
	Password string `yaml:"password"`
	Name     string `yaml:"name"`
}

type CORSConfig struct {
	AllowedOrigins []string `yaml:"allowed_origins"`
}

type ResendConfig struct {
	APIKey        string `yaml:"api_key" default:""`
	WebhookSecret string `yaml:"webhook_secret" default:""`
}

type OIDCConfig struct {
	Issuer   string `yaml:"issuer" default:"https://auth.arorms.cn/realms/arorms"`
	Audience string `yaml:"audience" default:"email-backend-go"`
}

type MinIOConfig struct {
	Endpoint  string `yaml:"endpoint"`
	Bucket    string `yaml:"bucket"`
	AccessKey string `yaml:"access_key"`
	SecretKey string `yaml:"secret_key"`
	Region    string `yaml:"region"`
	Secure    bool   `yaml:"secure"`
}

type EmailConfig struct {
	Domain           string `yaml:"domain" default:"arorms.cn"`
	MaxFileSize      int    `yaml:"max_file_size" default:"10485760"`
	MaxTotalFileSize int    `yaml:"max_total_file_size" default:"41943040"`
	MaxFileCount     int    `yaml:"max_file_count" default:"10"`
}

func Load(path string) (Configs, error) {
	var cfg Configs
	if err := configor.Load(&cfg, path); err != nil {
		return Configs{}, fmt.Errorf("load config %s: %w", path, err)
	}
	return cfg, nil
}
