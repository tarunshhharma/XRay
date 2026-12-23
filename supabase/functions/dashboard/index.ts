import postgres from 'npm:postgres@4.3.0'
import { dashboard } from './handler.ts'

const url = Deno.env.get('SUPABASE_DB_URL')
if (!url) throw new Error('SUPABASE_DB_URL is required')
const sql = postgres(url, {
  prepare: false,
  max: 2,
  idle_timeout: 20,
  connect_timeout: 5,
})
Deno.serve((request) =>
  dashboard(
    request,
    async (statement, values = []) => await sql.unsafe(statement, values),
  ),
)
