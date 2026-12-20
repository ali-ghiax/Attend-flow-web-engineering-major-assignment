# Local login

Demo seeding is disabled in production. These accounts are synthetic.

Request a magic link at `/sign-in`, then open `/dev/mailbox`.

| Role | Email |
| --- | --- |
| Platform administrator | zara.a@example.net |
| CUSIT institution administrator | walter.r@example.net |
| CUSIT coordinator | qrstuv.w@example.org |
| CUSIT student 001682 | aaron.s@example.org |
| CUSIT inactive student | fiona.g@example.net |
| NUST institution administrator | xena.w@example.org |
| NUST coordinator | yosef.c@example.com |
| NUST student 001682 | nathan.k@example.net |

Seeded CUSIT attendance tokens:

- Open workshop: `/attend/cusit-open-workshop-token`
- Upcoming seminar: `/attend/cusit-upcoming-seminar-token`
- Paused clinic: `/attend/cusit-paused-clinic-token`
- Closed briefing: `/attend/cusit-closed-briefing-token`

The same registration number `001682` exists at both institutions and refers to different students.
