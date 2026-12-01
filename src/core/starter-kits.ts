import { starterKitValues, type components } from '../api/schema.js'

export type StarterKit = components['schemas']['StarterKit']

export const STARTER_KITS = starterKitValues

/**
 * Keyed by the API's enum, so a kit the spec adds fails the type check until someone decides its
 * label and whether it is Laravel. The name doesn't say: `laravel-go` and `laravel-rust` run on Go
 * and Rust and the API reports them as frameworks of their own, while `agent-kit` is Laravel.
 */
const KITS: Record<StarterKit, { label: string; laravel: boolean }> = {
  laravel: { label: 'Laravel', laravel: true },
  'laravel-react': { label: 'Laravel + React', laravel: true },
  'laravel-vue': { label: 'Laravel + Vue', laravel: true },
  'laravel-livewire': { label: 'Laravel + Livewire', laravel: true },
  'laravel-svelte': { label: 'Laravel + Svelte', laravel: true },
  'laravel-rust': { label: 'Laravel Rust', laravel: false },
  'laravel-go': { label: 'Laravel Go', laravel: false },
  'agent-kit': { label: 'Agent Kit', laravel: true },
  nextjs: { label: 'Next.js', laravel: false },
  nuxt: { label: 'Nuxt', laravel: false },
  express: { label: 'Express', laravel: false },
  go: { label: 'Go', laravel: false },
  django: { label: 'Django', laravel: false },
  fastapi: { label: 'FastAPI', laravel: false },
  rails: { label: 'Rails', laravel: false },
  astro: { label: 'Astro', laravel: false },
}

export const starterKitOptions = (): { value: StarterKit; label: string }[] =>
  STARTER_KITS.map((kit) => ({ value: kit, label: KITS[kit].label }))

export const isLaravelKit = (kit: StarterKit): boolean => KITS[kit].laravel
