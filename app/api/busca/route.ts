import { NextResponse } from 'next/server'
import { getSupabase } from '@/lib/supabase'
import { athletesFromSpecs } from '@/lib/racketSearch'
import { precoExibivel } from '@/lib/preco'

export const revalidate = 300

type Row = {
  name: string
  slug: string
  price: number | null
  price_updated_at: string | null
  last_sync_status: string | null
  is_active: boolean | null
  fora_de_linha: boolean | null
  nome_base: string | null
  model_year: number | null
  specs_extra: Record<string, unknown> | null
  brands: { name: string } | { name: string }[] | null
}

export async function GET() {
  const sb = getSupabase()
  const { data, error } = await sb
    .from('rackets')
    .select('name, slug, price, price_updated_at, last_sync_status, is_active, fora_de_linha, nome_base, model_year, specs_extra, brands(name)')
    .eq('publicada', true)
    .order('name')

  if (error) return NextResponse.json([], { status: 500 })

  const items = ((data ?? []) as Row[]).map(r => ({
    name: r.name,
    slug: r.slug,
    price: precoExibivel(r) ? r.price : null, // preço velho/falho não aparece (lib/preco.ts)
    nome_base: r.nome_base,
    model_year: r.model_year,
    atletas: athletesFromSpecs(r.specs_extra),
    brand: Array.isArray(r.brands) ? (r.brands[0]?.name ?? null) : (r.brands?.name ?? null),
  }))

  return NextResponse.json(items, {
    headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60' },
  })
}
