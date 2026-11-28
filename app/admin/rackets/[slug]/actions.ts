'use server'

import { auth } from '@/auth'
import { getSupabaseAdmin } from '@/lib/supabase'
import { calcularMotor, temSpecsParaMotor } from '@/lib/motor'
import { revalidatePath } from 'next/cache'

async function assertAdmin(): Promise<string> {
  const session = await auth()
  if (!session?.user?.email || session.user.email !== process.env.ADMIN_EMAIL) {
    throw new Error('Unauthorized')
  }
  return session.user.email
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TechEntry { nome: string; tipo: string }

export interface FisicosData {
  name: string
  face_material: string
  core: string
  weight_g: number | null
  balance: string
  espessura_mm: number | null
  furos: number | null
  superficie: string
  model_year: number | null
  tecnologias: TechEntry[]
}

export type DimKey =
  | 'power' | 'control' | 'comfort' | 'maneuverability'
  | 'stability' | 'spin' | 'forgiveness'

export interface NotaChange {
  dim: DimKey
  value: number
}

export interface EditorialData {
  price: number | null
  publicada: boolean
  is_active: boolean
  destaque_atleta: boolean
  atleta: string
  nivel_override: 'iniciante' | 'intermediario' | 'avancado' | null
  nivel_override_motivo: string | null
  summary: string
  perfil_resumo: string
  observations: string[]
  ai_drafted: boolean
  reviewed: boolean
}

// ─── Bloco A: Dados Físicos + recálculo ───────────────────────────────────────

export async function salvarFisicos(slug: string, data: FisicosData) {
  await assertAdmin()
  const sb = getSupabaseAdmin()

  const { data: racket, error } = await sb
    .from('rackets')
    .select('id, specs_extra, format')
    .eq('slug', slug)
    .single()
  if (error || !racket) throw new Error('Raqueta não encontrada')

  const currentExtra = (racket.specs_extra as Record<string, unknown>) ?? {}
  const newExtra: Record<string, unknown> = {
    ...currentExtra,
    superficie: data.superficie,
    furos: data.furos,
    espessura_mm: data.espessura_mm,
    tecnologias: data.tecnologias,
  }

  await sb.from('rackets').update({
    name: data.name || null,
    face_material: data.face_material || null,
    core: data.core || null,
    weight_g: data.weight_g,
    balance: data.balance || null,
    model_year: data.model_year,
    specs_extra: newExtra,
  }).eq('slug', slug)

  // Sem NENHUMA spec de material/núcleo/formato/balance o motor devolveria o perfil plano 5/5/5 (dado
  // inventado): salva os dados físicos mas não recalcula nem sobrescreve os scores (null = desconhecido).
  if (!temSpecsParaMotor({ face_material: data.face_material, core: data.core, format: racket.format, balance: data.balance })) {
    revalidatePath(`/admin/rackets/${slug}`)
    revalidatePath(`/raquetes/${slug}`)
    return { ok: true, motor: null }
  }

  // Run motor calculation (all 7 dims)
  const motorResult = calcularMotor({
    format: racket.format,
    superficie: data.superficie,
    furos: data.furos,
    espessura_mm: data.espessura_mm,
    tecnologias: data.tecnologias,
    face_material: data.face_material,
    core: data.core,
    weight_g: data.weight_g,
    balance: data.balance,
  })

  // Fetch current insights to respect existing editorial overrides
  const { data: ins } = await sb
    .from('racket_insights')
    .select('overrides, motor_cache, perfil_resumo')
    .eq('racket_id', racket.id)
    .single()

  const overrides = (ins?.overrides as Record<string, { motivo?: string } | unknown> | null) ?? {}

  // Motor é agora fonte de verdade para todas as 7 dims.
  // Overrides editoriais (sem "bulk-heurístico" no motivo) são preservados.
  // Overrides heurísticos são removidos — motor os substitui.
  const cleanedOverrides: Record<string, unknown> = {}
  for (const [dim, entry] of Object.entries(overrides)) {
    const motivo = (entry as { motivo?: string })?.motivo ?? ''
    if (!motivo.includes('bulk-heurístico')) {
      cleanedOverrides[dim] = entry
    }
  }

  const newCache: Record<string, number> = {
    spin:            motorResult.spin,
    comfort:         motorResult.comfort,
    stability:       motorResult.stability,
    power:           motorResult.power,
    control:         motorResult.control,
    maneuverability: motorResult.maneuverability,
    forgiveness:     motorResult.forgiveness,
  }

  const DIMS = ['spin', 'comfort', 'stability', 'power', 'control', 'maneuverability', 'forgiveness'] as const
  const effectiveUpdates: Record<string, unknown> = { motor_cache: newCache, overrides: cleanedOverrides }
  for (const dim of DIMS) {
    const hasEditorial = dim in cleanedOverrides
    if (!hasEditorial) effectiveUpdates[dim] = motorResult[dim]
  }

  // Sinaliza que o perfil_resumo pode estar desatualizado quando specs mudam
  if (ins?.perfil_resumo) {
    effectiveUpdates.perfil_resumo_revisar = true
  }

  await sb.from('racket_insights').update(effectiveUpdates).eq('racket_id', racket.id)

  revalidatePath(`/admin/rackets/${slug}`)
  revalidatePath(`/raquetes/${slug}`)
  return { ok: true, motor: motorResult }
}

// ─── Bloco B: Note overrides ──────────────────────────────────────────────────

export async function salvarOverrides(slug: string, changes: NotaChange[], motivo: string) {
  const email = await assertAdmin()
  if (!motivo.trim()) throw new Error('Motivo obrigatório')

  const sb = getSupabaseAdmin()
  const { data: racket } = await sb.from('rackets').select('id').eq('slug', slug).single()
  if (!racket) throw new Error('Raqueta não encontrada')

  const { data: ins } = await sb
    .from('racket_insights')
    .select('motor_cache, overrides, power, control, comfort, maneuverability, stability, spin, forgiveness')
    .eq('racket_id', racket.id)
    .single()

  const overrides = { ...((ins?.overrides as Record<string, unknown>) ?? {}) }
  const motorCache = (ins?.motor_cache as Record<string, number | null>) ?? {}
  const effectiveValues: Record<string, number> = {}

  for (const ch of changes) {
    const motorVal =
      motorCache[ch.dim] ??
      ((ins as Record<string, number | null> | null)?.[ch.dim] ?? null)

    overrides[ch.dim] = {
      value: ch.value,
      motivo: motivo.trim(),
      por: email,
      em: new Date().toISOString(),
      motor_at_time: motorVal,
    }
    effectiveValues[ch.dim] = ch.value
  }

  await sb.from('racket_insights').update({
    ...effectiveValues,
    overrides,
    reviewed: true,
  }).eq('racket_id', racket.id)

  revalidatePath(`/admin/rackets/${slug}`)
  revalidatePath(`/raquetes/${slug}`)
  return { ok: true }
}

export async function reverterOverride(slug: string, dim: DimKey) {
  await assertAdmin()
  const sb = getSupabaseAdmin()

  const { data: racket } = await sb.from('rackets').select('id').eq('slug', slug).single()
  if (!racket) throw new Error('Raqueta não encontrada')

  const { data: ins } = await sb
    .from('racket_insights')
    .select('motor_cache, overrides')
    .eq('racket_id', racket.id)
    .single()

  const overrides = { ...((ins?.overrides as Record<string, { motor_at_time?: number | null }>) ?? {}) }
  const motorCache = (ins?.motor_cache as Record<string, number | null>) ?? {}

  const motorVal = overrides[dim]?.motor_at_time ?? motorCache[dim] ?? null
  delete overrides[dim]

  const update: Record<string, unknown> = { overrides }
  if (motorVal != null) update[dim] = motorVal

  await sb.from('racket_insights').update(update).eq('racket_id', racket.id)

  revalidatePath(`/admin/rackets/${slug}`)
  revalidatePath(`/raquetes/${slug}`)
  return { ok: true }
}

// ─── Bloco C: Editorial ────────────────────────────────────────────────────────

export async function salvarEditorial(slug: string, data: EditorialData) {
  await assertAdmin()
  const sb = getSupabaseAdmin()

  const { data: racket } = await sb
    .from('rackets')
    .select('id, specs_extra')
    .eq('slug', slug)
    .single()
  if (!racket) throw new Error('Raqueta não encontrada')

  const currentExtra = (racket.specs_extra as Record<string, unknown>) ?? {}
  const newExtra: Record<string, unknown> = {
    ...currentExtra,
    atleta: data.atleta || undefined,
  }
  delete newExtra.saida_de_bola
  // Clean up undefined keys
  Object.keys(newExtra).forEach(k => newExtra[k] === undefined && delete newExtra[k])

  await sb.from('rackets').update({
    price: data.price,
    publicada: data.publicada,
    is_active: data.is_active,
    fora_de_linha: !data.is_active,
    destaque_atleta: data.destaque_atleta,
    specs_extra: newExtra,
  }).eq('slug', slug)

  if (data.nivel_override && !data.nivel_override_motivo?.trim()) {
    throw new Error('Motivo obrigatório quando nivel override está preenchido.')
  }

  await sb.from('racket_insights').update({
    nivel_override: data.nivel_override,
    nivel_override_motivo: data.nivel_override ? (data.nivel_override_motivo || null) : null,
    summary: data.summary || null,
    perfil_resumo: data.perfil_resumo || null,
    perfil_resumo_revisar: false,
    observations: data.observations,
    ai_drafted: data.ai_drafted,
    reviewed: data.reviewed,
  }).eq('racket_id', racket.id)

  revalidatePath(`/admin/rackets/${slug}`)
  revalidatePath(`/raquetes/${slug}`)
  revalidatePath('/')
  return { ok: true }
}
