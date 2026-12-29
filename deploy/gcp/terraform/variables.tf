variable "project_id" {
  type        = string
  description = "GCP project ID (same project hosting Kist CMS)"
}

variable "region" {
  type        = string
  default     = "europe-west2"
  description = "UK GDPR region (London)"
}

variable "service_name" {
  type        = string
  default     = "kist-sites"
  description = "Cloud Run v2 service name"
}

variable "image" {
  type        = string
  description = "Container image URI in Artifact Registry"
}

variable "cloudsql_instance_name" {
  type        = string
  description = "Existing Kist CMS Cloud SQL PostgreSQL 16 instance name to share"
}

variable "platform_control_host" {
  type        = string
  default     = "sites.kistcms.org.uk"
  description = "Control plane hostname serving /_admin, /auth/*, and /api/v1/provision"
}

variable "platform_subdomain_suffix" {
  type        = string
  default     = "kistsites.org.uk"
  description = "Wildcard subdomain suffix for charity sites (<slug>.<suffix>)"
}

variable "default_kist_base_url" {
  type        = string
  description = "Base URL of the paired Kist CMS instance"
}

variable "min_instances" {
  type        = number
  default     = 0
  description = "Minimum Cloud Run instances (0 for scale-to-zero)"
}

variable "max_instances" {
  type        = number
  default     = 4
  description = "Maximum Cloud Run instances"
}

variable "deletion_protection" {
  type        = bool
  default     = true
  description = "Enable Cloud Run deletion protection"
}

variable "cloudflare_zone_id" {
  type        = string
  default     = ""
  description = "Optional Cloudflare Zone ID for Cloudflare for SaaS custom hostnames and cache purging"
}

variable "cloudflare_api_token" {
  type        = string
  default     = ""
  sensitive   = true
  description = "Optional Cloudflare API token (Zone:Cache Purge + SSL and Certificates:Edit)"
}

variable "cloudflare_fallback_origin" {
  type        = string
  default     = "fallback.kistsites.org.uk"
  description = "Cloudflare for SaaS fallback origin hostname"
}

variable "kist_sites_sso_secret" {
  type        = string
  default     = ""
  sensitive   = true
  description = "Shared UTF-8 HMAC-SHA256 secret matching Kist CMS KIST_SITES_SSO_SECRET (auto-generated if empty)"
}

variable "provisioning_api_secret" {
  type        = string
  default     = ""
  sensitive   = true
  description = "Shared Bearer token matching Kist CMS KIST_SITES_PROVISION_SECRET (auto-generated if empty)"
}

variable "edge_proxy_secret" {
  type        = string
  default     = ""
  sensitive   = true
  description = "Shared secret matching Cloudflare Worker EDGE_PROXY_SECRET (X-Kist-Edge-Secret header) for authenticated X-Forwarded-Host trust"
}
