/**
 * Illustrations en ligne (Unsplash, licence libre). Chargées à la demande, avec repli silencieux si le réseau
 * est indisponible (les composants masquent l'image en cas d'erreur).
 */
const u = (id: string, w = 800) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`;

export const IMAGES = {
  login: u("photo-1552664730-d307ca884978", 1600),
  dashboard: u("photo-1460925895917-afdab827c52f"),
  invoices: u("photo-1554224155-6726b3ff858f"),
  stock: u("photo-1586528116311-ad8dd3c8310d"),
  deals: u("photo-1600880292203-757bb62b4baf"),
  outreach: u("photo-1516321318423-f06f85e504b3"),
  team: u("photo-1521737604893-d14cc237f11d"),
  analytics: u("photo-1551288049-bebda4e38f71"),
  ai: u("photo-1677442136019-21780ecad995"),
  knowledge: u("photo-1556761175-5973dc0f32e7"),
};
