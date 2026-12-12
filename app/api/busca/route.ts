import { NextResponse } from 'next/server'
import { getSupabase } from '@/lib/supabase'
import { athletesFromSpecs } from '@/lib/racketSearch'

export const revalidate = 300

type Row = {
  name: string
  slug: string
  price: number | null
  nome_base: string | null
  model_year: number | null
  specs_extra: Record<string, unknown> | null
  brands: { name: string } | { name: string }[] | null
}

export async function GET() {
  const sb = getSupabase()
  const { data, error } = await sb
    .from('rackets')
    .select('name, slug, price, nome_base, model_year, specs_extra, brands(name)')
    .eq('publicada', true)
    .order('name')

  if (error) return NextResponse.json([], { status: 500 })

  const items = ((data ?? []) as Row[]).map(r => ({
    name: r.name,
    slug: r.slug,
    price: r.price,
    nome_base: r.nome_base,
    model_year: r.model_year,
    atletas: athletesFromSpecs(r.specs_extra),
    brand: Array.isArray(r.brands) ? (r.brands[0]?.name ?? null) : (r.brands?.name ?? null),
  }))

  return NextResponse.json(items, {
    headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60' },
  })
}
