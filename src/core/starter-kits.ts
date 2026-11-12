import { starterKitValues, type components } from '../api/schema.js'

export type StarterKit = components['schemas']['StarterKit']

export const STARTER_KITS = starterKitValues

/** Keyed by the API's enum, so a kit the spec adds fails the type check until it has a label. */
const LABELS: Record<StarterKit, string> = {
  laravel: 'Laravel',
  'laravel-react': 'Laravel + React',
  'laravel-vue': 'Laravel + Vue',
  'laravel-livewire': 'Laravel + Livewire',
  'laravel-svelte': 'Laravel + Svelte',
  nextjs: 'Next.js',
  nuxt: 'Nuxt',
  express: 'Express',
  go: 'Go',
  django: 'Django',
  fastapi: 'FastAPI',
  rails: 'Rails',
  astro: 'Astro',
}

export const starterKitOptions = (): { value: StarterKit; label: string }[] =>
  STARTER_KITS.map((kit) => ({ value: kit, label: LABELS[kit] }))

export const isLaravelKit = (kit: StarterKit): boolean => kit.startsWith('laravel')
