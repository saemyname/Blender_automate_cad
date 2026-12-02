// Words on a drawing, with where they are.   swift tools/ocr.swift <page.png>
// Prints one line per piece of text: x0 y0 x1 y1 (fractions of the image, origin top-left), then the text.
// Uses the text recognition built into macOS; nothing is sent anywhere.
import Foundation
import Vision
import AppKit
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fputs("cannot read \(path)\n", stderr); exit(1) }
let req = VNRecognizeTextRequest(); req.recognitionLevel = .accurate; req.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
for o in req.results ?? [] { guard let t = o.topCandidates(1).first else { continue }; let b = o.boundingBox
  print(String(format: "%.4f %.4f %.4f %.4f %@", b.minX, 1 - b.maxY, b.maxX, 1 - b.minY, t.string)) }
