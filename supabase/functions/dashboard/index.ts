import postgres from 'npm:postgres@4.3.0'
import { dashboard } from './handler.ts'

const url = Deno.env.get('SUPABASE_DB_URL')
const base = Deno.env.get('SUPABASE_URL')
if (!url || !base) throw new Error('Dashboard configuration missing')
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
    base + '/functions/v1',
  ),
)
