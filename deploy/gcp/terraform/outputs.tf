output "service_url" {
  description = "Cloud Run v2 service URL"
  value       = google_cloud_run_v2_service.kist_sites.uri
}

output "service_account_email" {
  description = "Least-privilege Cloud Run service account email"
  value       = google_service_account.kist_sites_run.email
}

output "artifact_registry_repository" {
  description = "Artifact Registry Docker repository path"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.kist_sites.repository_id}"
}

output "database_name" {
  description = "Logical PostgreSQL 16 database name on shared Cloud SQL instance"
  value       = google_sql_database.kist_sites.name
}

output "secret_ids" {
  description = "Map of managed Secret Manager secret IDs in europe-west2"
  value = {
    for k, s in google_secret_manager_secret.secrets : k => s.secret_id
  }
}
