import { Modal } from "./ui";

const ROWS: [string, string][] = [
  ["Ctrl + K  (⌘ + K)", "Ouvrir la recherche globale et la palette de commandes"],
  ["?", "Afficher cette aide"],
  ["↑ ↓ puis Entrée", "Naviguer dans la palette de commandes"],
  ["Échap", "Fermer une fenêtre, un tiroir ou la palette"],
  ["Tab / Maj + Tab", "Passer d'un champ à l'autre (tout est utilisable au clavier)"],
];

/** TRV-05 — Fenêtre d'aide des raccourcis clavier (touche « ? »). */
export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Raccourcis clavier" subtitle="Disponibles sur tous les écrans">
      <table className="table" aria-label="Liste des raccourcis clavier">
        <tbody>
          {ROWS.map(([k, d]) => (
            <tr key={k}>
              <td><kbd>{k}</kbd></td>
              <td>{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
