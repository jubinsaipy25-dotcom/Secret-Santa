# Secret Santa — Friends

Secret Santa app with organizer links, invitation links, unique random assignments, private reveal links and WhatsApp sharing. Data is stored in Supabase Postgres (free tier), not on the web server's temporary filesystem.

## 1. Create the free database
1. Create a project at https://supabase.com.
2. In the project, open **SQL Editor** → **New query**.
3. Paste all contents of `supabase/schema.sql` and click **Run**.
4. Open **Project Settings → API** (or **API Keys**). Copy the Project URL and the `service_role` secret key. Keep the service-role key private; enter it only in Render environment variables, never in browser code or GitHub.

## 2. Deploy on Render
1. Create a Web Service connected to this GitHub repository.
2. Runtime: Node. Build command: `npm install`. Start command: `npm start`.
3. Choose the Free instance type.
4. In **Environment Variables**, add:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your service_role secret key
   - `BASE_URL` = your deployed Render URL, e.g. `https://your-service.onrender.com`
5. Deploy. The free web service may sleep when idle; the database remains stored in Supabase.

## Local run
Node.js 20+: `npm install`, then set the three environment variables above and run `npm start`.

## Workflow
Organizer creates event and saves organizer URL; shares invitation URL; participants join using distinct names; organizer closes registration and runs draw; organizer shares each private reveal URL through WhatsApp. The dashboard does not show recipient assignments.
