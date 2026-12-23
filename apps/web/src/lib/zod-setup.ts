import { config } from 'zod'
// The content security policy forbids eval, which zod would otherwise probe for.
config({ jitless: true })
