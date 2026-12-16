import SwiftUI

/// The app publishes the same contours it uses for its 32-point and larger avatars.
struct SecondfireFlame: Decodable {
  let body: [[CGPoint]]
  let eyes: [[CGPoint]]
  let outline: Bool
  let darkEyes: Bool

  func portrait(color: Color, size: CGFloat) -> some View {
    let shape = scaled(body, size)
    return ZStack {
      if outline {
        shape.stroke(Color(red: 119/255, green: 121/255, blue: 128/255),
                     style: StrokeStyle(lineWidth: 2, lineJoin: .round))
      }
      shape.fill(color)
      scaled(eyes, size).fill(darkEyes ? Color(red: 24/255, green: 25/255, blue: 28/255) : Color.white)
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
