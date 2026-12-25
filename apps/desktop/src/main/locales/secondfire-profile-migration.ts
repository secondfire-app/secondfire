/** Shown before the first window when the previous app's profile could not be copied. */
export const profileMigrationItalian = {
  "Secondfire could not copy your profile from the previous version.":
    "Secondfire non è riuscito a copiare il tuo profilo dalla versione precedente.",
  "Nothing was deleted: your data is still where it was. Check that the disk has free space, then click Try Again. If you continue, you will have to sign in again and redo this Mac’s settings.":
    "Non è stato cancellato niente: i tuoi dati sono ancora al loro posto. Controlla che ci sia spazio libero sul disco, poi premi Riprova. Se continui, dovrai accedere di nuovo e rifare le impostazioni di questo Mac.",
  "Close the previous version of Secondfire to complete the migration.":
    "Chiudi la versione precedente di Secondfire per completare il passaggio.",
  "Quit the previous app window and click Try Again, or quit and reopen Secondfire after closing it.":
    "Esci dalla finestra precedente e premi Riprova, oppure esci e riapri Secondfire dopo averla chiusa.",
  "Try Again": "Riprova",
  "Continue Anyway": "Continua comunque",
  Quit: "Esci",
};

export const profileMigrationEnglish = Object.fromEntries(
  Object.keys(profileMigrationItalian).map((text) => [text, text]),
);
