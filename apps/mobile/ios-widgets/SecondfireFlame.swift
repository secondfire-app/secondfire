import SwiftUI

/// The app publishes the same contours it uses for its 32-point and larger avatars.
struct SecondfireFlame: Decodable {
  let body: [[CGPoint]]
  let back: [[CGPoint]]?
  let front: [[CGPoint]]?
  let detail: Int?
  let eyes: [[CGPoint]]
  let outline: Bool
  let darkEyes: Bool
  let blackEyes: Bool?

  func portrait(color: Color, size: CGFloat) -> some View {
    let shape = scaled(body, size)
    let ink = detail.map {
      Color(red: Double($0 >> 16) / 255, green: Double(($0 >> 8) & 255) / 255, blue: Double($0 & 255) / 255)
    } ?? color
    return ZStack {
      if let back { scaled(back, size).fill(ink) }
      if outline {
        shape.stroke(Color(red: 119/255, green: 121/255, blue: 128/255),
                     style: StrokeStyle(lineWidth: 2, lineJoin: .round))
      }
      shape.fill(color)
      if let front { scaled(front, size).fill(ink) }
      scaled(eyes, size).fill(blackEyes == true ? Color.black : (darkEyes ? Color(red: 23/255, green: 23/255, blue: 28/255) : Color.white))
    }
  }

  private func scaled(_ contours: [[CGPoint]], _ size: CGFloat) -> Path {
    var path = Path()
    for points in contours {
      path.addLines(points)
      path.closeSubpath()
    }
    return path.applying(CGAffineTransform(scaleX: size / 32, y: size / 32))
  }
}
