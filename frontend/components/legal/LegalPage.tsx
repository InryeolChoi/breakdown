import {effectiveDate, operator} from './site';
import './legal.css';

/** A plain text page: no 3D scene, readable without JavaScript, linked from the airport and the login dialog. */
export default function LegalPage({title, other, children}: {title: string; other: {href: string; label: string}; children: React.ReactNode}) {
  return <main className="legal-page">
    <nav className="legal-nav" aria-label="히든라운지">
      <a href="/">← 히든라운지로 돌아가기</a>
      <a href={other.href}>{other.label}</a>
    </nav>
    <article>
      <h1>{title}</h1>
      <p className="legal-meta">
        {effectiveDate ? `시행일: ${effectiveDate}` : '시행 전 문서입니다. 시행일은 일반 공개일에 정해집니다.'}
        {' · '}운영: {operator.label} · 문의: <a href={`mailto:${operator.email}`}>{operator.email}</a>
      </p>
      {children}
    </article>
  </main>;
}

export function Table({head, rows}: {head: string[]; rows: React.ReactNode[][]}) {
  return <div className="legal-table"><table>
    <thead><tr>{head.map(cell => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}
