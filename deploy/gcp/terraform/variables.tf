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
}

variable "platform_subdomain_suffix" {
  type        = string
  default     = "kistsites.org.uk"
}

variable "default_kist_base_url" {
  type        = string
  description = "Base URL of the paired Kist CMS instance"
}

variable "min_instances" {
  type    = number
  default = 0
}

variable "max_instances" {
  type    = number
  default = 4
}
