import AVFoundation
let a = CommandLine.arguments, v = AVURLAsset(url: URL(fileURLWithPath: a[1])), s = AVURLAsset(url: URL(fileURLWithPath: a[2])), out = URL(fileURLWithPath: a[3]); try? FileManager.default.removeItem(at: out)
let c = AVMutableComposition(), vt = try await v.loadTracks(withMediaType: .video)[0], at = try await s.loadTracks(withMediaType: .audio)[0], vd = try await v.load(.duration), ad = try await s.load(.duration)
try c.addMutableTrack(withMediaType: .video, preferredTrackID: 1)!.insertTimeRange(CMTimeRange(start: .zero, duration: vd), of: vt, at: .zero)
try c.addMutableTrack(withMediaType: .audio, preferredTrackID: 2)!.insertTimeRange(CMTimeRange(start: .zero, duration: CMTimeMinimum(vd, ad)), of: at, at: .zero)
let e = AVAssetExportSession(asset: c, presetName: AVAssetExportPresetPassthrough)!; e.shouldOptimizeForNetworkUse = true; try await e.export(to: out, as: .mp4)
let r = AVURLAsset(url: out); for t in try await r.load(.tracks) { print(t.mediaType.rawValue, try await t.load(.timeRange).duration.seconds) }
