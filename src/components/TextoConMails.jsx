import { partesConMails } from '@/lib/clientes';

// El texto tal cual lo cargó Compras, con los mails como links (2026-12-02).
export default function TextoConMails({ texto }) {
    return partesConMails(texto).map((p, i) => (p.mail
        ? <a key={i} href={`mailto:${p.mail}`}>{p.mail}</a>
        : <span key={i}>{p.texto}</span>));
}
