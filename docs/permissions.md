# Permissions

Policies deny by default. Roles are resolved from database memberships on every protected operation. URL slugs, hidden inputs and QR tokens are not authority.

| Action | Platform admin | Institution admin | Coordinator | Student |
| --- | --- | --- | --- | --- |
| Create or suspend institution | Yes | No | No | No |
| Read student identities or attendance | No routine access | Own institution | Assigned societies | Own records |
| Manage societies and coordinators | No | Own institution | No | No |
| Import roster, publish events, review, export | No | Own institution | Assigned societies | No |
| Submit attendance | No | No | No | Own verified profile |
| Assign plans | Yes | Course-mode upgrade or scheduled downgrade for own institution | No | No |
| Download export | No | Re-authorised institution scope | Re-authorised society scope | No |

Coordinator queries are limited to assigned society IDs. Cross-tenant IDs return 404. Removing a coordinator deletes that user's sessions.

Last active institution administrator cannot be removed.
