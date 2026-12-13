import { createFileRoute } from '@tanstack/react-router';
import licenses from '../generated/licenses.json';

export const Route = createFileRoute('/about')({ component: About });

function About() {
  return (
    <>
      <header className="pn-pagehead">
        <p className="np-eyebrow">about</p>
        <h1 className="np-title" tabIndex={-1}>
          built on open source
        </h1>
        <p className="np-body">
          panna is a static web app: every tool runs in your browser, in web workers, with the libraries below. none of them phone home.
        </p>
      </header>
      <p className="np-body">
        the optional redaction engine is{' '}
        <a className="np-link" href="https://github.com/ArtifexSoftware/mupdf.js" rel="noreferrer">
          mupdf.js
        </a>{' '}
        1.28.6 by artifex, under the agpl-3.0. it runs in its own worker and only downloads when you redact. its complete source, and the
        source of panna’s worker around it (<span className="mono">packages/engine-agpl</span>), is available under the same licence:{' '}
        <a className="np-link" href="https://github.com/Satyam085/panna" rel="noreferrer">
          panna’s source on github
        </a>
        .
      </p>
      <table className="pn-table">
        <caption className="vh">open-source licenses</caption>
        <thead>
          <tr>
            <th scope="col">package</th>
            <th scope="col">version</th>
            <th scope="col">license</th>
          </tr>
        </thead>
        <tbody>
          {licenses.map((l) => (
            <tr key={`${l.name}@${l.version}`}>
              <td>
                <a href={l.url} rel="noreferrer noopener" target="_blank" className="np-link">
                  {l.name}
                </a>
                {l.author && <span className="pn-muted np-body-sm"> · {l.author}</span>}
              </td>
              <td className="mono">{l.version}</td>
              <td className="mono">{l.license}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
