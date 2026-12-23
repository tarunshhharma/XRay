import postgres from 'npm:postgres@4.3.0'
import { handle, type Receipt } from './handler.ts'

const url = Deno.env.get('SUPABASE_DB_URL')
if (!url) throw new Error('SUPABASE_DB_URL is required')
const sql = postgres(url, {
  prepare: false,
  max: 2,
  idle_timeout: 20,
  connect_timeout: 5,
})

export const ingest = (request: Request) =>
  handle(request, async (input) => {
    const [receipt] = await sql<Receipt[]>`
    select * from relay.ingest(
      ${input.slug}, ${input.body}, ${sql.json(input.headers)},
      ${input.kind}, ${input.order}
    )`
    return receipt
  })
