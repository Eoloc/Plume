// Navigateur par défaut (PLU-75) : ligne « Navigateur par défaut » de la
// section « Général » des paramètres (src/main/default-browser.ts).

// default : Plume ouvre les liens http et https des autres applications ;
// notDefault : un autre navigateur les ouvre ; unavailable : hors version
// installée (npm run dev, npm run preview), Plume n'est inscrit nulle part.
export type DefaultBrowserState = 'default' | 'notDefault' | 'unavailable'
