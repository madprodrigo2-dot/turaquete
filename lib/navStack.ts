// Pilha das páginas DO SITE visitadas nesta aba (sessionStorage). Existe porque o "Voltar" não pode
// confiar em window.history.length: ele conta também as páginas externas (Google, redes). Quem chega
// do Google tem length > 1, e router.back() o devolveria ao Google em vez de mantê-lo no site.
// Escrita por components/NavTracker.tsx; lida por components/BackButton.tsx.

const KEY = 'tq_nav_stack_v1'
const MAX = 50

export function readStack(): string[] {
  try {
    const raw = sessionStorage.getItem(KEY)
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function writeStack(stack: string[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stack.slice(-MAX)))
  } catch {
    /* sessionStorage bloqueado: sem pilha, o Voltar usa sempre a rota de respaldo (seguro) */
  }
}

// Existe uma página anterior do site na qual o usuário pode voltar?
export function hasPreviousInSite(): boolean {
  return readStack().length > 1 && window.history.length > 1
}

// Texto do botão "Voltar" quando o destino é a página da marca (chegada de fora do site).
// Marcas de nome longo (ex.: "Flow Beach Tennis") caem no texto genérico para não quebrar o cabeçalho
// no mobile. Quando há página anterior do site, o botão volta a dizer só "Voltar" (ver BackButton).
export const MAX_MARCA_NO_BOTAO = 16

export function labelVerMaisMarca(nomeMarca: string | null | undefined): string {
  const n = (nomeMarca ?? '').trim()
  return n && n.length <= MAX_MARCA_NO_BOTAO ? `Ver mais da ${n}` : 'Ver mais raquetes'
}

// O texto do botão (BackButton) depende da pilha, que só existe no navegador. Para não piscar ("Ver mais" no HTML do servidor
// e "Voltar" depois da hidratação), a decisão vive num atributo de <html> (data-nav-back) que o CSS usa para mostrar um texto ou
// o outro: este script inline roda no <head>, antes do primeiro pintado, e o NavTracker mantém o atributo nas navegações internas.
export const ATTR_VOLTAR = 'data-nav-back'

// Script do <head>. Replica EXATAMENTE a regra do NavTracker (cargaExterna + pilha) para o primeiro carregamento:
//  - externo (sem histórico, ou sem referrer do mesmo site e sem ser reload/back_forward): a pilha recomeça, sem "Voltar";
//  - senão a pilha é preservada, e o NavTracker acrescentaria a rota atual se ela não for o topo.
export const SCRIPT_VOLTAR_NO_SITE = `(function(){try{var h=history.length,n=performance.getEntriesByType&&performance.getEntriesByType('navigation')[0],ext;if(h<=1)ext=true;else if(n&&(n.type==='reload'||n.type==='back_forward'))ext=false;else{try{ext=!document.referrer||new URL(document.referrer).origin!==location.origin}catch(e){ext=true}}var s=[];try{var v=JSON.parse(sessionStorage.getItem('${KEY}')||'[]');if(Array.isArray(v))s=v.filter(function(x){return typeof x==='string'})}catch(e){}var l=s.length;if(l>0&&s[l-1]!==location.pathname)l++;if(!ext&&l>1&&h>1)document.documentElement.setAttribute('${ATTR_VOLTAR}','1')}catch(e){}})()`

// Mantém o atributo em sincronia com a pilha (chamado pelo NavTracker depois de atualizá-la).
export function sincronizarAtributoVoltar(): void {
  document.documentElement.toggleAttribute(ATTR_VOLTAR, hasPreviousInSite())
}
