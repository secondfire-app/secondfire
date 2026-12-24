import Foundation

/// Wording of the foreground request, in the language of the Mac.
struct SecondfirePanelText {
  static let italian = Locale.preferredLanguages.first?.hasPrefix("it") == true
  static let title =
    italian
    ? "Secondfire ha bisogno per un momento del controllo in primo piano"
    : "Secondfire needs foreground control for a moment"
  static let bot = italian ? "Agente" : "Bot"
  static let unnamed = italian ? "Agente senza nome" : "Unnamed bot"
  static let answers = italian ? ["Più tardi", "Consenti"] : ["Later", "Allow"]
}
