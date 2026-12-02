import { partesConMails, lineasDeMails } from '@/lib/clientes';

// Si un mail no entra en el ancho, que corte después de la @ y no en
// cualquier letra.
function Mail({ mail }) {
    const at = mail.indexOf('@') + 1;
    return <a href={`mailto:${mail}`}>{mail.slice(0, at)}<wbr />{mail.slice(at)}</a>;
}

const Partes = ({ partes }) => partes.map((p, i) => (p.mail
    ? <Mail key={i} mail={p.mail} />
    : <span key={i}>{p.texto}</span>));

// El texto tal cual lo cargó Compras, con los mails como links (2026-12-02).
export default function TextoConMails({ texto }) {
    return <Partes partes={partesConMails(texto)} />;
}

// La columna Mail: un mail por renglón, para que se lea entero.
export function MailsEnLineas({ texto }) {
    return lineasDeMails(texto).map((linea, i) => (
        <span key={i} className="cli-mail-linea"><Partes partes={linea} /></span>
    ));
}
