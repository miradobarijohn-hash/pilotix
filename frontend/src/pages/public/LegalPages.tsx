import { Link } from "react-router-dom";
import { SITE } from "../../config/site";
import { resetConsent } from "../../lib/consent";
import { usePageMeta } from "../../lib/meta";
import { PublicLayout } from "./PublicLayout";

export function PrivacyPage() {
  usePageMeta({ title: "Politique de confidentialité", description: `Comment ${SITE.name} collecte, utilise et protège les données personnelles, et comment exercer vos droits.`, path: "/confidentialite" });
  return (
    <PublicLayout>
      <article className="legal">
        <h1>Politique de confidentialité</h1>
        <p className="meta">Dernière mise à jour : {SITE.updated}</p>
        <p>
          Cette page explique quelles données {SITE.name} traite, pourquoi, combien de temps et comment exercer vos droits, conformément à la loi malgache n° 2014-038 sur la protection des données à caractère personnel et, pour les personnes situées dans l'Union européenne, au RGPD.
        </p>

        <h2>1. Qui est responsable de vos données ?</h2>
        <ul>
          <li><strong>Utilisateurs de {SITE.name}</strong> (comptes de connexion) : {SITE.company}, {SITE.address}, est responsable du traitement.</li>
          <li><strong>Prospects et clients de nos clients</strong> : l'entreprise qui utilise {SITE.name} décide des finalités et choisit les contacts à prospecter ; elle est responsable du traitement. {SITE.company} agit comme sous-traitant et n'utilise ces données que pour fournir le service.</li>
        </ul>
        <p>Contact pour toute question sur vos données : <a href={`mailto:${SITE.dataEmail}`}>{SITE.dataEmail}</a>.</p>

        <h2>2. Quelles données, pourquoi et sur quelle base ?</h2>
        <table>
          <thead><tr><th>Données</th><th>Finalité</th><th>Base légale</th></tr></thead>
          <tbody>
            <tr><td>Nom, e-mail, rôle, mot de passe (stocké chiffré, jamais en clair), code d'authentification à deux facteurs</td><td>Créer et sécuriser votre compte, vous connecter</td><td>Exécution du contrat</td></tr>
            <tr><td>Journal d'audit (actions, date, adresse IP)</td><td>Sécurité, traçabilité, preuve de conformité</td><td>Intérêt légitime ; obligation de sécurité</td></tr>
            <tr><td>Coordonnées professionnelles de prospects (nom, fonction, entreprise, e-mail, téléphone), historique d'échanges</td><td>Prospection commerciale B2B et gestion de la relation client par votre entreprise</td><td>Intérêt légitime ou consentement, choisi et enregistré pour chaque contact</td></tr>
            <tr><td>Consentements, refus, désinscriptions</td><td>Respecter vos choix et ne plus vous contacter</td><td>Obligation légale</td></tr>
            <tr><td>Mesure d'audience anonyme du site (facultative)</td><td>Améliorer le site</td><td>Consentement</td></tr>
          </tbody>
        </table>
        <p>Nous ne vendons aucune donnée. Aucune décision produisant un effet juridique n'est prise de manière entièrement automatisée : les messages générés par l'IA sont relus et validés par un humain avant tout envoi.</p>

        <h2>3. Qui reçoit les données ?</h2>
        <p>Seulement les personnes habilitées de votre organisation et nos prestataires techniques, liés par contrat :</p>
        <ul>
          <li>hébergement du site et des bases de données : {SITE.host} ;</li>
          <li>envoi des e-mails : Brevo ;</li>
          <li>génération de texte par IA : Google (Gemini). Les données personnelles sont pseudonymisées avant l'envoi : noms, e-mails et téléphones sont remplacés par des repères ;</li>
          <li>stockage de fichiers (logos, pièces jointes), le cas échéant.</li>
        </ul>
        <p>Certains prestataires peuvent traiter des données hors de Madagascar ; nous veillons à ce que des garanties contractuelles appropriées existent.</p>

        <h2>4. Combien de temps ?</h2>
        <ul>
          <li>Compte utilisateur : pendant la durée du contrat, puis suppression ou anonymisation à la clôture.</li>
          <li>Prospects : selon la durée définie par votre entreprise dans les paramètres de conformité, puis suppression ou anonymisation automatique.</li>
          <li>Journal d'audit : conservé pour la sécurité et la preuve, pour une durée limitée.</li>
          <li>Consentement aux cookies : 6 mois, puis nouvelle demande.</li>
        </ul>

        <h2>5. Vos droits</h2>
        <p>Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, la limitation ou l'opposition au traitement, et la portabilité. Pour arrêter de recevoir des messages, cliquez sur le lien de désinscription présent dans chaque e-mail : il est pris en compte immédiatement.</p>
        <p>Écrivez à <a href={`mailto:${SITE.dataEmail}`}>{SITE.dataEmail}</a> en indiquant votre demande ; nous répondons sous un mois. Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir la Commission malgache de l'informatique et des libertés (CMIL).</p>

        <h2>6. Cookies et traceurs</h2>
        <ul>
          <li><strong>Indispensable</strong> : un cookie de session sécurisé (httpOnly) garde votre connexion ouverte. Il ne nécessite pas de consentement.</li>
          <li><strong>Préférences</strong> : le thème (clair ou sombre) et votre choix sur les cookies sont mémorisés dans votre navigateur.</li>
          <li><strong>Mesure d'audience (facultative)</strong> : sans cookie publicitaire, seulement si vous acceptez. Vous pouvez changer d'avis à tout moment.</li>
        </ul>
        <p><button type="button" className="btn btn-sm" onClick={resetConsent}>Modifier mon choix sur les cookies</button></p>

        <h2>7. Sécurité</h2>
        <p>Connexion chiffrée (HTTPS), mots de passe hachés, double authentification disponible, blocage après plusieurs échecs de connexion, cloisonnement par organisation, journal d'audit à chaînage cryptographique et sauvegardes.</p>

        <h2>8. Modifications</h2>
        <p>Cette politique peut évoluer ; la date de mise à jour figure en haut de page. Voir aussi nos <Link to="/conditions">conditions générales d'utilisation</Link>.</p>
      </article>
    </PublicLayout>
  );
}

export function TermsPage() {
  usePageMeta({ title: "Conditions générales d'utilisation", description: `Règles d'utilisation du service ${SITE.name} et mentions légales de ${SITE.company}.`, path: "/conditions" });
  return (
    <PublicLayout>
      <article className="legal">
        <h1>Conditions générales d'utilisation</h1>
        <p className="meta">Dernière mise à jour : {SITE.updated}</p>

        <h2>1. Objet</h2>
        <p>Les présentes conditions encadrent l'utilisation du service {SITE.name}, proposé par {SITE.company} : gestion commerciale (clients, devis, factures, stock) et prospection assistée par l'IA. En vous connectant, vous les acceptez.</p>

        <h2>2. Accès au service</h2>
        <ul>
          <li>L'accès se fait par un compte nominatif créé ou invité par le responsable de votre organisation.</li>
          <li>Vous protégez vos identifiants, ne les partagez pas et signalez toute utilisation suspecte. L'activation de la double authentification est recommandée.</li>
          <li>Les droits dépendent de votre rôle (Responsable, Commercial, Évaluateur).</li>
        </ul>

        <h2>3. Obligations de l'utilisateur</h2>
        <ul>
          <li>Prospecter uniquement des contacts professionnels pour lesquels une base légale existe (intérêt légitime ou consentement) et renseigner sa source.</li>
          <li>Respecter immédiatement toute opposition ou désinscription ; ne pas contourner la liste d'exclusion.</li>
          <li>Relire les messages générés par l'IA avant de les approuver : l'utilisateur reste responsable du contenu envoyé.</li>
          <li>Ne pas envoyer de contenu illicite, trompeur ou de spam, ni tenter d'accéder aux données d'une autre organisation.</li>
        </ul>

        <h2>4. Intelligence artificielle</h2>
        <p>Les scores, recommandations et textes générés sont des aides à la décision. Ils peuvent comporter des erreurs. Chaque score est expliqué et toute action d'envoi demande une validation humaine.</p>

        <h2>5. Données personnelles</h2>
        <p>Le traitement des données est décrit dans la <Link to="/confidentialite">politique de confidentialité</Link>. Votre organisation reste responsable des données de ses prospects et clients.</p>

        <h2>6. Disponibilité et responsabilité</h2>
        <p>Nous mettons en œuvre les moyens raisonnables pour assurer un service continu et sécurisé, sans garantie d'absence d'interruption (maintenance, incident, force majeure). Notre responsabilité ne couvre pas l'usage illicite du service par un utilisateur ni les décisions commerciales prises à partir des recommandations de l'IA.</p>

        <h2>7. Propriété intellectuelle</h2>
        <p>Le logiciel, la marque et les contenus de {SITE.name} appartiennent à {SITE.company}. Vos données restent les vôtres ; vous pouvez les exporter.</p>

        <h2>8. Suspension et fin</h2>
        <p>Nous pouvons suspendre un compte en cas de manquement grave ou d'usage frauduleux. Votre responsable peut désactiver un compte à tout moment.</p>

        <h2>9. Droit applicable</h2>
        <p>Ces conditions sont régies par le droit malgache. En cas de litige, les parties recherchent d'abord une solution amiable ; à défaut, les tribunaux compétents d'Antananarivo sont saisis.</p>

        <h2 id="mentions">10. Mentions légales</h2>
        <ul>
          <li>Éditeur : {SITE.company}, {SITE.address}</li>
          <li>NIF : {SITE.nif} · STAT : {SITE.stat} · RCS : {SITE.rcs}</li>
          <li>Contact : <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a></li>
          <li>Hébergeur : {SITE.host}</li>
        </ul>
      </article>
    </PublicLayout>
  );
}
