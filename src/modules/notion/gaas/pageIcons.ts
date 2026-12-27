/**
 * Ícone de página: um texto só, para caber no campo `icon` que já existe.
 *   emoji            "🚀" (qualquer um, colado ou da lista)
 *   ícone de linha   "i:board" ou "i:board:#0e7490"
 *   letra no bloco   "sq:#0284c7:A"
 *   imagem           "data:image/png;base64,..." (já reduzida para 96px)
 */
import {
  Bell, BookOpen, Bookmark, Bot, Briefcase, Bug, Calendar, ChartBar, ChartLine, ChartPie, CircleCheck, CircleHelp, Clock, Cloud, Code, Compass, CreditCard,
  Database, DollarSign, Eye, FileText, Filter, Flag, FlaskConical, Folder, Gift, Globe, Handshake, Heart, House, Image, Inbox, Key, Layers, LayoutTemplate, Lightbulb, Link, List,
  Lock, Mail, Map, MapPin, Megaphone, MessageCircle, MousePointerClick, Package, Palette, Percent, Phone, PiggyBank, Puzzle, Rocket, Route, Scale, Search, Send, Settings,
  Shield, ShoppingCart, Smartphone, Sparkles, SquareKanban, Star, Store, Tag, Target, ThumbsUp, TrendingUp, Trophy, User, Users, Wallet, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

export type ParsedIcon =
  | { kind: 'none' }
  | { kind: 'emoji'; value: string }
  | { kind: 'line'; name: string; color?: string; Icon: LucideIcon }
  | { kind: 'letter'; color: string; letter: string }
  | { kind: 'image'; src: string };

/** Nome guardado, componente e palavras de busca em português. O nome não pode mudar: está gravado nas páginas. */
export const LINE_ICONS: { name: string; Icon: LucideIcon; words: string }[] = [
  { name: 'home', Icon: House, words: 'casa inicio home' }, { name: 'board', Icon: SquareKanban, words: 'quadro kanban board tarefas' },
  { name: 'map', Icon: Map, words: 'mapa roadmap' }, { name: 'bot', Icon: Bot, words: 'robo ia agente' },
  { name: 'doc', Icon: FileText, words: 'documento pagina arquivo texto' }, { name: 'list', Icon: List, words: 'lista' },
  { name: 'folder', Icon: Folder, words: 'pasta' }, { name: 'inbox', Icon: Inbox, words: 'caixa entrada entrega' },
  { name: 'calendar', Icon: Calendar, words: 'calendario data agenda' }, { name: 'clock', Icon: Clock, words: 'relogio hora prazo' },
  { name: 'flag', Icon: Flag, words: 'bandeira iniciativa marco' }, { name: 'target', Icon: Target, words: 'alvo meta objetivo' },
  { name: 'rocket', Icon: Rocket, words: 'foguete lancamento aquisicao' }, { name: 'zap', Icon: Zap, words: 'raio rapido energia' },
  { name: 'star', Icon: Star, words: 'estrela favorito' }, { name: 'heart', Icon: Heart, words: 'coracao fidelidade' },
  { name: 'trophy', Icon: Trophy, words: 'trofeu resultado premio' }, { name: 'thumb', Icon: ThumbsUp, words: 'joinha aprovado positivo' },
  { name: 'check', Icon: CircleCheck, words: 'check concluido feito' }, { name: 'help', Icon: CircleHelp, words: 'duvida ajuda pergunta' },
  { name: 'bell', Icon: Bell, words: 'sino aviso alerta push' }, { name: 'eye', Icon: Eye, words: 'olho ver visao' },
  { name: 'search', Icon: Search, words: 'busca lupa investigacao' }, { name: 'filter', Icon: Filter, words: 'filtro funil' },
  { name: 'bars', Icon: ChartBar, words: 'grafico barras analise' }, { name: 'line', Icon: ChartLine, words: 'grafico linha tendencia' },
  { name: 'pie', Icon: ChartPie, words: 'grafico pizza fatia' }, { name: 'trend', Icon: TrendingUp, words: 'crescimento alta growth' },
  { name: 'percent', Icon: Percent, words: 'porcentagem taxa conversao desconto' }, { name: 'dollar', Icon: DollarSign, words: 'dinheiro custo cac' },
  { name: 'card', Icon: CreditCard, words: 'cartao credito' }, { name: 'wallet', Icon: Wallet, words: 'carteira rentabilizacao' },
  { name: 'piggy', Icon: PiggyBank, words: 'cofrinho economia' }, { name: 'gift', Icon: Gift, words: 'presente oferta beneficio' },
  { name: 'cart', Icon: ShoppingCart, words: 'carrinho compra' }, { name: 'store', Icon: Store, words: 'loja varejo parceiro' },
  { name: 'tag', Icon: Tag, words: 'etiqueta preco segmento' }, { name: 'package', Icon: Package, words: 'pacote produto' },
  { name: 'handshake', Icon: Handshake, words: 'parceria acordo aperto mao' }, { name: 'briefcase', Icon: Briefcase, words: 'maleta trabalho negocio' },
  { name: 'user', Icon: User, words: 'pessoa cliente usuario' }, { name: 'users', Icon: Users, words: 'pessoas time publico equipe' },
  { name: 'mail', Icon: Mail, words: 'email carta' }, { name: 'message', Icon: MessageCircle, words: 'mensagem whatsapp conversa' },
  { name: 'phone', Icon: Phone, words: 'telefone sms ligacao' }, { name: 'mobile', Icon: Smartphone, words: 'celular app' },
  { name: 'send', Icon: Send, words: 'enviar disparo' }, { name: 'megaphone', Icon: Megaphone, words: 'megafone midia campanha anuncio' },
  { name: 'click', Icon: MousePointerClick, words: 'clique' }, { name: 'link', Icon: Link, words: 'link url' },
  { name: 'globe', Icon: Globe, words: 'mundo site web' }, { name: 'pin', Icon: MapPin, words: 'local alfinete' },
  { name: 'route', Icon: Route, words: 'rota jornada regua' }, { name: 'compass', Icon: Compass, words: 'bussola plano direcao' },
  { name: 'layers', Icon: Layers, words: 'camadas estrutura' }, { name: 'template', Icon: LayoutTemplate, words: 'modelo template layout' },
  { name: 'database', Icon: Database, words: 'banco dados base' }, { name: 'cloud', Icon: Cloud, words: 'nuvem salesforce' },
  { name: 'code', Icon: Code, words: 'codigo dev' }, { name: 'bug', Icon: Bug, words: 'erro bug correcao' },
  { name: 'wrench', Icon: Wrench, words: 'ferramenta manutencao' }, { name: 'settings', Icon: Settings, words: 'ajustes engrenagem operacao' },
  { name: 'puzzle', Icon: Puzzle, words: 'quebra cabeca integracao' }, { name: 'flask', Icon: FlaskConical, words: 'teste experimento laboratorio' },
  { name: 'bulb', Icon: Lightbulb, words: 'ideia lampada insight' }, { name: 'sparkles', Icon: Sparkles, words: 'brilho novo magica' },
  { name: 'book', Icon: BookOpen, words: 'livro wiki conhecimento' }, { name: 'bookmark', Icon: Bookmark, words: 'marcador salvo' },
  { name: 'scale', Icon: Scale, words: 'balanca decisao' }, { name: 'shield', Icon: Shield, words: 'escudo seguros protecao' },
  { name: 'lock', Icon: Lock, words: 'cadeado seguranca' }, { name: 'key', Icon: Key, words: 'chave acesso' },
  { name: 'palette', Icon: Palette, words: 'paleta criativo design' }, { name: 'image', Icon: Image, words: 'imagem foto' },
];
const LINE_BY_NAME = new globalThis.Map(LINE_ICONS.map(i => [i.name, i.Icon]));

export const ICON_COLORS = ['#475569', '#0e7490', '#0284c7', '#4f46e5', '#7c3aed', '#be185d', '#c02626', '#c2410c', '#a16207', '#15803d', '#0f766e'];

const HEX = /^#[0-9a-f]{6}$/i;
const firstLetter = (text: string) => (Array.from(text.trim())[0] || '?').toUpperCase();
export const letterIcon = (color: string, text: string) => `sq:${HEX.test(color) ? color : '#64748b'}:${firstLetter(text)}`;
export const lineIcon = (name: string, color?: string) => (color ? `i:${name}:${color}` : `i:${name}`);

export function parseIcon(raw?: string | null): ParsedIcon {
  const value = (raw || '').trim();
  if (!value) return { kind: 'none' };
  if (/^data:image\/(png|webp|jpeg);base64,/.test(value)) return { kind: 'image', src: value };
  const sq = /^sq:(#[0-9a-f]{6}):(.+)$/iu.exec(value);
  if (sq) return { kind: 'letter', color: sq[1], letter: firstLetter(sq[2]) };
  const line = /^i:([a-z]+)(?::(#[0-9a-f]{6}))?$/i.exec(value);
  if (line) {
    const Icon = LINE_BY_NAME.get(line[1]);
    return Icon ? { kind: 'line', name: line[1], color: line[2], Icon } : { kind: 'none' };
  }
  // Prefixo desconhecido ou endereço nunca aparece como texto na tela.
  if (/^(i:|sq:|data:|https?:)/i.test(value)) return { kind: 'none' };
  return { kind: 'emoji', value };
}

/** Emojis com palavras de busca. Fora da lista, a pessoa cola qualquer um no campo de busca. */
const E = `😀 feliz sorriso|😄 alegre|😂 rindo|😊 contente|😍 apaixonado|😎 legal oculos|🤓 nerd|🧐 investigar|🤔 pensando duvida|😴 sono|🥳 festa|😅 alivio|😱 susto|🤯 uau|🙌 comemorar|👏 palmas|👍 joinha positivo|👎 negativo|👋 ola oi|🤝 parceria acordo|💪 forca|🙏 obrigado|👀 olhos ver|🧠 cerebro ia|👤 pessoa|👥 pessoas time|🧑‍💻 dev computador
🚀 foguete lancamento|🎯 alvo meta|⚡ raio rapido|🔥 fogo quente|✨ brilho novo|⭐ estrela|🌟 estrela brilho|💎 diamante premium|🏆 trofeu|🥇 ouro primeiro|🎉 festa|🎁 presente oferta|💡 ideia insight|📌 alfinete|📍 local|🚩 bandeira|🏁 chegada|🧭 bussola plano|🗺️ mapa roadmap|🛣️ estrada|🧩 quebra cabeca|🎲 dado aposta|🎨 arte criativo|🧪 teste experimento|🔬 microscopio|🔎 busca lupa investigacao
📊 grafico barras|📈 crescimento alta|📉 queda baixa|📋 prancheta lista|📝 nota escrever|📄 documento pagina|📁 pasta|🗂️ arquivos|📚 livros wiki|📖 livro|📅 calendario|⏰ relogio prazo|⏳ ampulheta espera|✅ check feito|☑️ caixa|❌ nao erro|⚠️ atencao alerta|❗ importante|❓ duvida|🛑 pare|💯 cem|🔔 sino aviso|🔒 cadeado|🔑 chave|🏷️ etiqueta|🔖 marcador|📎 clipe|✂️ tesoura|📐 regua spec|⚖️ balanca decisao
💰 dinheiro rentabilizacao|💵 nota dinheiro|💳 cartao credito|🏦 banco|🧾 recibo custo|🪙 moeda|🛒 carrinho compra|🛍️ sacola loja|🏪 loja varejo|🏬 shopping|📦 pacote produto|🛡️ escudo seguros|☂️ guarda chuva protecao|🚗 carro|🏠 casa inicio|🏢 empresa|❤️ coracao|💚 coracao verde|💙 coracao azul|💜 coracao roxo
📣 megafone midia|📢 anuncio|💬 mensagem conversa|📧 email|✉️ carta email|📱 celular app|📞 telefone|💻 notebook|🖥️ computador|🌐 site web|🔗 link|🤖 robo ia agente|⚙️ engrenagem operacao|🛠️ ferramentas|🔧 chave ferramenta|🧰 caixa ferramentas|🔌 plugue integracao|🔋 bateria|📡 antena|💾 salvar|🗄️ arquivo banco dados|☁️ nuvem|🐛 bug erro|🧹 limpeza|♻️ reciclar reativar|🔄 ciclo loop|🎬 video|📷 foto
🌱 broto crescer|🌳 arvore|🌵 cacto|🍀 trevo sorte|🌸 flor|🌻 girassol|☀️ sol|🌙 lua|🌈 arco iris|❄️ gelo|🌊 onda|🐶 cachorro|🐱 gato|🦊 raposa|🦁 leao|🐼 panda|🦄 unicornio|🦅 aguia|🐝 abelha|🦋 borboleta|☕ cafe|🍕 pizza|🍎 maca|🍺 cerveja|⚽ futebol|🏀 basquete|🎮 jogo|🎧 fone|🎵 musica|✈️ aviao viagem|🇧🇷 brasil bandeira
🔴 vermelho|🟠 laranja|🟡 amarelo|🟢 verde|🔵 azul|🟣 roxo|⚫ preto|⚪ branco|🟥 quadrado vermelho|🟦 quadrado azul|🟩 quadrado verde|🟪 quadrado roxo`;
export const EMOJIS = E.split(/[|\n]/).map(x => { const at = x.indexOf(' '); return { emoji: x.slice(0, at), words: x.slice(at + 1) }; });

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const matchWords = (words: string, query: string) => plain(query).split(/\s+/).every(q => plain(words).includes(q));
/** Emoji colado ou digitado que não está na lista (Win + ponto, por exemplo). */
export function typedEmoji(text: string): string {
  const v = text.trim();
  return v.length <= 24 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v) && !/[\p{L}<>]/u.test(v) ? v : '';
}

/** Reduz a imagem para 96px no próprio navegador: cabe na página e não depende de endereço externo. */
export async function imageIcon(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) throw new Error('Use PNG, JPG, WebP, GIF ou SVG.');
  if (file.size > 5_000_000) throw new Error('Use uma imagem de até 5 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const el = document.createElement('img'); el.onload = () => ok(el); el.onerror = () => no(new Error('Não foi possível ler esta imagem.')); el.src = url; });
    const size = 96, w = img.naturalWidth || size, h = img.naturalHeight || size, k = Math.min(size / w, size / h);
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível ler esta imagem.');
    ctx.drawImage(img, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
    return canvas.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
