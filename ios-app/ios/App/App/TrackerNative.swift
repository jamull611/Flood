// Native features of the iPad/iPhone app for the Adjuster Claim Tracker:
//  - LiDAR room scanning with Apple's RoomPlan (walls, doors, windows, openings, fixtures)
//  - saving files (zip, PDF, 3D model) through the share sheet
// The tracker page calls these as Capacitor.nativePromise('TrackerNative', <method>, {...}).
import UIKit
import Capacitor
import ARKit
import RoomPlan
import ReplayKit
import Photos
import CoreImage
import SceneKit
import AVFoundation

/// The app's main screen: the tracker web page, with the TrackerNative plugin added.
class MainViewController: CAPBridgeViewController, UIGestureRecognizerDelegate {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TrackerNativePlugin())
        // Apple Pencil: some taps never reach the web page, so catch Pencil taps here and hand them to the page,
        // which taps whatever is under the tip (and ignores it if the page already got the tap itself).
        let pen = UITapGestureRecognizer(target: self, action: #selector(penTap(_:)))
        pen.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
        pen.cancelsTouchesInView = false
        pen.delegate = self
        webView?.addGestureRecognizer(pen)
    }

    @objc private func penTap(_ g: UITapGestureRecognizer) {
        guard let wv = webView else { return }
        let p = g.location(in: wv)
        wv.evaluateJavaScript("window.__penTap && window.__penTap(\(p.x), \(p.y))", completionHandler: nil)
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}

@objc(TrackerNativePlugin)
public class TrackerNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrackerNativePlugin"
    public let jsName = "TrackerNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scanRoom", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "export3D", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetScan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeScanPhoto", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickWalls", returnType: CAPPluginReturnPromise),
    ]
    // Photos taken during scans, waiting for the page to collect them (one at a time keeps memory low).
    private var scanPhotos: [String: Data] = [:]

    // Rooms scanned one after another share one AR session, so they come out in the same
    // coordinates and line up on the floor plan. A new session starts after resetScan or a restart.
    private var arSession: ARSession?
    private var sessionId = ""
    private var rooms: [CapturedRoom] = []
    private var scanner: RoomScanViewController?

    @objc func info(_ call: CAPPluginCall) {
        call.resolve([
            "platform": "ios",
            "roomScan": RoomCaptureSession.isSupported,
            "pickWalls": ARWorldTrackingConfiguration.isSupported,
            "build": Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
            "roomsThisSession": rooms.count,
            "model": UIDevice.current.model,
            "system": UIDevice.current.systemVersion,
        ])
    }

    @objc func scanRoom(_ call: CAPPluginCall) {
        guard RoomCaptureSession.isSupported else {
            call.reject("This device has no LiDAR scanner. Room scanning needs an iPad Pro (2020 or newer) or an iPhone Pro.", "unsupported")
            return
        }
        let title = call.getString("title") ?? "Scan a room"
        let autoPhotos = call.getBool("autoPhotos") ?? false
        let record = call.getBool("record") ?? false
        DispatchQueue.main.async {
            // One scanner screen (and one AR session) is kept for the whole visit: starting a fresh scanner
            // for each room restarts tracking, and the rooms then land on top of each other.
            if self.arSession == nil || self.scanner == nil {
                self.arSession = ARSession(); self.sessionId = UUID().uuidString
                let vc = RoomScanViewController(arSession: self.arSession!)
                vc.modalPresentationStyle = .fullScreen
                self.scanner = vc
            }
            let vc = self.scanner!
            vc.prepare(title: title, autoPhotos: autoPhotos, record: record)
            vc.onFinish = { room, error in
                var photos: [[String: Any]] = []
                for p in vc.photos {
                    let id = UUID().uuidString
                    self.scanPhotos[id] = p.data
                    photos.append(["id": id, "taken": p.taken.timeIntervalSince1970 * 1000, "w": p.w, "h": p.h])
                }
                vc.photos = []
                let video = vc.videoStatus ?? ""
                if let room = room {
                    self.rooms.append(room)
                    var out = RoomExport.room(room)
                    out["session"] = self.sessionId
                    out["index"] = self.rooms.count - 1
                    call.resolve(["room": out, "photos": photos, "video": video])
                } else if !photos.isEmpty {
                    // Cancelled, but keep the photos that were taken.
                    call.resolve(["photos": photos, "video": video, "cancelled": true, "error": error?.localizedDescription ?? ""])
                } else if let error = error {
                    call.reject(error.localizedDescription, "scan")
                } else {
                    call.reject("Scan cancelled", "cancelled")
                }
            }
            self.bridge?.viewController?.present(vc, animated: true)
        }
    }

    /// Measure a room by pointing at each wall (instead of the automatic scan).
    @objc func pickWalls(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "Pick walls"
        DispatchQueue.main.async {
            if self.arSession == nil { self.arSession = ARSession(); self.sessionId = UUID().uuidString }
            let vc = WallPickViewController(session: self.arSession!, title: title)
            vc.modalPresentationStyle = .fullScreen
            vc.onFinish = { room in
                if var room = room { room["session"] = self.sessionId; call.resolve(["room": room]) }
                else { call.reject("Cancelled", "cancelled") }
            }
            self.bridge?.viewController?.present(vc, animated: true)
        }
    }

    /// Builds one 3D model (USDZ) of the rooms scanned this session and offers to save or share it.
    @objc func export3D(_ call: CAPPluginCall) {
        guard !rooms.isEmpty else { call.reject("No rooms scanned since the app was opened. The 3D model needs this session's scans.", "empty"); return }
        let name = Self.cleanName(call.getString("name") ?? "Floor plan") + ".usdz"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        let rooms = self.rooms
        Task {
            do {
                try? FileManager.default.removeItem(at: url)
                if rooms.count == 1 {
                    try rooms[0].export(to: url)
                } else {
                    let structure = try await StructureBuilder(options: [.beautifyObjects]).capturedStructure(from: rooms)
                    try structure.export(to: url)
                }
                await MainActor.run { self.share(url, call: call) }
            } catch {
                call.reject("Couldn't build the 3D model: \(error.localizedDescription)", "export")
            }
        }
    }

    @objc func resetScan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.arSession?.pause()
            self.arSession = nil
            self.scanner = nil
            self.rooms = []
            call.resolve()
        }
    }

    @objc func takeScanPhoto(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let data = scanPhotos.removeValue(forKey: id) else { call.reject("Photo not found", "missing"); return }
        call.resolve(["data": data.base64EncodedString()])
    }

    @objc func saveFile(_ call: CAPPluginCall) {
        let name = Self.cleanName(call.getString("name") ?? "file")
        guard let data = Data(base64Encoded: call.getString("data") ?? "") else { call.reject("No file data", "save"); return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try? FileManager.default.removeItem(at: url)
            try data.write(to: url)
        } catch { call.reject(error.localizedDescription, "save"); return }
        DispatchQueue.main.async { self.share(url, call: call) }
    }

    private func share(_ url: URL, call: CAPPluginCall) {
        guard let host = bridge?.viewController else { call.reject("No screen to show the share sheet", "save"); return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = host.view
            pop.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        sheet.completionWithItemsHandler = { _, done, _, error in
            if let error = error { call.reject(error.localizedDescription, "save") }
            else if done { call.resolve(["where": "the place you picked"]) }
            else { call.reject("Not saved", "cancelled") }
        }
        host.present(sheet, animated: true)
    }

    static func cleanName(_ s: String) -> String {
        let bad = CharacterSet(charactersIn: "\\/:*?\"<>|")
        let t = s.components(separatedBy: bad).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? "file" : t
    }
}

/// Full-screen scanner. Walk the room; tap Done to finish, then Save room once the result is shown.
final class RoomScanViewController: UIViewController, RoomCaptureViewDelegate, RoomCaptureSessionDelegate {
    var onFinish: ((CapturedRoom?, Error?) -> Void)?
    private let arSession: ARSession
    private var titleText = ""
    private var captureView: RoomCaptureView!
    private var result: CapturedRoom?
    private var scanning = false
    private var finished = false
    private let doneButton = UIButton(type: .system)
    private let cancelButton = UIButton(type: .system)
    private let titleLabel = UILabel()
    // guidance while scanning
    private let guide = UILabel()
    private lazy var lightButton = Torch.button(self, #selector(lightTapped))
    private var lightOffByUser = false
    private let checklist = UILabel()
    private let liveMap = LiveMapView()
    private weak var viewDelegate: RoomCaptureSessionDelegate?
    private var gapCount = 0
    private var lastInstruction: RoomCaptureSession.Instruction = .normal
    private var tipIndex = 0
    private var tipTimer: Timer?
    private var warnedGaps = false
    private let tips = [
        "Walk slowly along each wall, about 4–6 ft away.",
        "Tilt up now and then so it sees where the walls meet the ceiling.",
        "Point at every door and window until it's outlined.",
        "Look into closets and behind open doors.",
        "Finish where you started so the walls close up.",
    ]
    private let shutterButton = UIButton(type: .system)
    private let countLabel = UILabel()
    private let flash = UIView()

    // Photos taken during this room's scan (shutter button, or automatically as you move around).
    struct ScanPhoto { let data: Data; let taken: Date; let w: Int; let h: Int }
    var photos: [ScanPhoto] = []
    var videoStatus: String?
    private var autoPhotos = false
    private var record = false
    private var recording = false
    private var autoTimer: Timer?
    private var lastShot: (pos: simd_float3, dir: simd_float3, at: Date)?
    private let ci = CIContext()
    private let maxAuto = 40

    init(arSession: ARSession) {
        self.arSession = arSession
        super.init(nibName: nil, bundle: nil)
    }

    /// Ready for the next room (the same capture view and AR session are reused).
    func prepare(title: String, autoPhotos: Bool, record: Bool) {
        titleText = title
        result = nil
        scanning = false
        finished = false
        photos = []
        videoStatus = nil
        lastShot = nil
        self.autoPhotos = autoPhotos
        self.record = record
        if isViewLoaded { countLabel.text = "" }
        if isViewLoaded {
            titleLabel.text = title
            doneButton.configuration?.title = "Done"
            doneButton.isEnabled = true
        }
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        captureView = RoomCaptureView(frame: view.bounds, arSession: arSession)
        captureView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        captureView.delegate = self
        // listen in on the scan for guidance, passing everything on to the scan view as before
        viewDelegate = captureView.captureSession.delegate
        captureView.captureSession.delegate = self
        view.addSubview(captureView)

        titleLabel.text = titleText
        titleLabel.textColor = .white
        titleLabel.font = .boldSystemFont(ofSize: 18)
        titleLabel.textAlignment = .center
        style(doneButton, "Done", filled: true)
        style(cancelButton, "Cancel", filled: false)
        doneButton.addTarget(self, action: #selector(doneTapped), for: .touchUpInside)
        var sc = UIButton.Configuration.filled()
        sc.image = UIImage(systemName: "camera.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 26, weight: .semibold))
        sc.cornerStyle = .capsule
        sc.baseBackgroundColor = .white
        sc.baseForegroundColor = .black
        sc.contentInsets = NSDirectionalEdgeInsets(top: 18, leading: 18, bottom: 18, trailing: 18)
        shutterButton.configuration = sc
        shutterButton.addTarget(self, action: #selector(shutterTapped), for: .touchUpInside)
        countLabel.textColor = .white
        countLabel.font = .boldSystemFont(ofSize: 15)
        countLabel.textAlignment = .center
        flash.backgroundColor = .white
        flash.alpha = 0
        flash.isUserInteractionEnabled = false
        flash.frame = view.bounds
        flash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        guide.textColor = .white
        guide.font = .boldSystemFont(ofSize: 20)
        guide.textAlignment = .center
        guide.numberOfLines = 0
        guide.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        guide.layer.cornerRadius = 12
        guide.clipsToBounds = true
        checklist.textColor = .white
        checklist.font = .systemFont(ofSize: 15, weight: .semibold)
        checklist.numberOfLines = 0
        checklist.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        checklist.layer.cornerRadius = 12
        checklist.clipsToBounds = true
        liveMap.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        liveMap.layer.cornerRadius = 12
        liveMap.clipsToBounds = true
        for v in [titleLabel, doneButton, cancelButton, shutterButton, countLabel, guide, checklist, liveMap, lightButton] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        view.addSubview(flash)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            cancelButton.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            cancelButton.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
            doneButton.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            doneButton.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
            titleLabel.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            titleLabel.centerYAnchor.constraint(equalTo: doneButton.centerYAnchor),
            shutterButton.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            shutterButton.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -24),
            countLabel.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            countLabel.bottomAnchor.constraint(equalTo: shutterButton.topAnchor, constant: -8),
            lightButton.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -24),
            lightButton.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -28),
            guide.topAnchor.constraint(equalTo: doneButton.bottomAnchor, constant: 12),
            guide.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            guide.widthAnchor.constraint(lessThanOrEqualTo: g.widthAnchor, multiplier: 0.75),
            liveMap.topAnchor.constraint(equalTo: guide.bottomAnchor, constant: 12),
            liveMap.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            liveMap.widthAnchor.constraint(equalToConstant: 230), liveMap.heightAnchor.constraint(equalToConstant: 230),
            checklist.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            checklist.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -24),
            checklist.widthAnchor.constraint(lessThanOrEqualToConstant: 300),
        ])
    }

    private func style(_ b: UIButton, _ text: String, filled: Bool) {
        var c = filled ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
        c.title = text
        c.cornerStyle = .capsule
        c.contentInsets = NSDirectionalEdgeInsets(top: 10, leading: 20, bottom: 10, trailing: 20)
        b.configuration = c
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !scanning && !finished && result == nil else { return }
        titleLabel.text = titleText
        countLabel.text = ""
        shutterButton.isHidden = false
        scanning = true
        UIApplication.shared.isIdleTimerDisabled = true
        captureView.captureSession.run(configuration: RoomCaptureSession.Configuration())
        if autoPhotos {
            autoTimer?.invalidate()
            autoTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.autoShot() }
        }
        if record { startRecording() }
        gapCount = 0; warnedGaps = false; lastInstruction = .normal; tipIndex = 0; lightOffByUser = false
        Torch.show(lightButton)
        liveMap.clear(); updateGuide(); updateChecklist(walls: 0, doors: 0, windows: 0, openings: 0, items: 0, floor: false)
        guide.isHidden = false; checklist.isHidden = false; liveMap.isHidden = false
        tipTimer?.invalidate()
        tipTimer = Timer.scheduledTimer(withTimeInterval: 7, repeats: true) { [weak self] _ in guard let self = self else { return }; self.tipIndex += 1; self.updateGuide() }
        darkCheck()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    @objc private func doneTapped() {
        if scanning && gapCount > 0 && !warnedGaps {
            warnedGaps = true
            let a = UIAlertController(title: "\(gapCount) gap\(gapCount == 1 ? "" : "s") in the walls",
                                      message: "The orange marks on the map are walls it hasn't found yet. Point the iPad at those spots, or finish anyway and fix them on the sketch.",
                                      preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "Keep scanning", style: .cancel))
            a.addAction(UIAlertAction(title: "Finish anyway", style: .default) { _ in self.doneTapped() })
            present(a, animated: true)
            return
        }
        if scanning {
            scanning = false
            tipTimer?.invalidate()
            Torch.set(false); Torch.show(lightButton)
            guide.isHidden = true; checklist.isHidden = true
            autoTimer?.invalidate()
            shutterButton.isHidden = true
            // Keep the AR session running so the next room lines up with this one.
            captureView.captureSession.stop(pauseARSession: false)
            doneButton.configuration?.title = "Finishing…"
            doneButton.isEnabled = false
        } else if let room = result {
            finish(room, nil)
        }
    }

    @objc private func cancelTapped() {
        autoTimer?.invalidate()
        tipTimer?.invalidate()
        Torch.set(false)
        if scanning { scanning = false; captureView.captureSession.stop(pauseARSession: false) }
        finish(nil, nil)
    }

    private func finish(_ room: CapturedRoom?, _ error: Error?) {
        guard !finished else { return }
        finished = true
        autoTimer?.invalidate()
        let close = { self.dismiss(animated: true) { self.onFinish?(room, error) } }
        if recording { stopRecording(then: close) } else { close() }
    }

    // MARK: photos from the scanner's own camera feed

    @objc private func shutterTapped() {
        guard scanning else { return }
        takePhoto(auto: false)
    }

    /// Takes a photo when you've moved about a meter or turned about 35° since the last one.
    private func autoShot() {
        guard scanning, let frame = arSession.currentFrame, case .normal = frame.camera.trackingState else { return }
        let autoCount = photos.count
        guard autoCount < maxAuto else { return }
        let t = frame.camera.transform
        let pos = simd_float3(t.columns.3.x, t.columns.3.y, t.columns.3.z)
        let dir = -simd_normalize(simd_float3(t.columns.2.x, t.columns.2.y, t.columns.2.z))
        if let last = lastShot {
            let moved = simd_distance(pos, last.pos), turned = acos(max(-1, min(1, simd_dot(dir, last.dir))))
            if Date().timeIntervalSince(last.at) < 2 || (moved < 1.0 && turned < 0.6) { return }
        }
        takePhoto(auto: true)
    }

    private func takePhoto(auto: Bool) {
        guard let frame = arSession.currentFrame else { return }
        let t = frame.camera.transform
        lastShot = (simd_float3(t.columns.3.x, t.columns.3.y, t.columns.3.z), -simd_normalize(simd_float3(t.columns.2.x, t.columns.2.y, t.columns.2.z)), Date())
        let orientation: CGImagePropertyOrientation
        switch view.window?.windowScene?.interfaceOrientation ?? .portrait {
        case .landscapeLeft: orientation = .down
        case .landscapeRight: orientation = .up
        case .portraitUpsideDown: orientation = .left
        default: orientation = .right
        }
        let buffer = frame.capturedImage
        if !auto {
            flash.alpha = 0.8
            UIView.animate(withDuration: 0.25) { self.flash.alpha = 0 }
        }
        DispatchQueue.global(qos: .userInitiated).async {
            var img = CIImage(cvPixelBuffer: buffer).oriented(orientation)
            let longSide = max(img.extent.width, img.extent.height), scale = min(1, 1600 / longSide)
            if scale < 1 { img = img.transformed(by: CGAffineTransform(scaleX: scale, y: scale)) }
            guard let cg = self.ci.createCGImage(img, from: img.extent),
                  let data = UIImage(cgImage: cg).jpegData(compressionQuality: 0.8) else { return }
            DispatchQueue.main.async {
                self.photos.append(ScanPhoto(data: data, taken: Date(), w: cg.width, h: cg.height))
                self.countLabel.text = "📷 \(self.photos.count)"
            }
        }
    }

    // MARK: video of the scan, saved to the Photos app

    private func startRecording() {
        let rec = RPScreenRecorder.shared()
        guard rec.isAvailable, !rec.isRecording else { videoStatus = "Screen recording isn't available right now."; return }
        rec.isMicrophoneEnabled = false
        rec.startRecording { error in
            DispatchQueue.main.async {
                if let error = error { self.videoStatus = "Video not recorded: \(error.localizedDescription)" }
                else { self.recording = true }
            }
        }
    }

    private func stopRecording(then done: @escaping () -> Void) {
        recording = false
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("scan-\(UUID().uuidString).mp4")
        RPScreenRecorder.shared().stopRecording(withOutput: url) { error in
            if let error = error {
                DispatchQueue.main.async { self.videoStatus = "Video not saved: \(error.localizedDescription)"; done() }
                return
            }
            PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
                guard status == .authorized || status == .limited else {
                    DispatchQueue.main.async { self.videoStatus = "Video not saved: allow Claim Tracker to add to Photos in Settings."; done() }
                    return
                }
                PHPhotoLibrary.shared().performChanges({
                    PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
                }) { ok, err in
                    try? FileManager.default.removeItem(at: url)
                    DispatchQueue.main.async {
                        self.videoStatus = ok ? "saved" : "Video not saved: \(err?.localizedDescription ?? "unknown error")"
                        done()
                    }
                }
            }
        }
    }

    // MARK: guidance (RoomCaptureSessionDelegate; every call is passed on to the scan view)

    func captureSession(_ session: RoomCaptureSession, didUpdate room: CapturedRoom) {
        viewDelegate?.captureSession(session, didUpdate: room)
        let walls = room.walls.map { RoomExport.segment($0) }, doors = room.doors.map { RoomExport.segment($0) }
        let windows = room.windows.map { RoomExport.segment($0) }, openings = room.openings.map { RoomExport.segment($0) }
        let floors: [[[Double]]] = room.floors.map { f in f.polygonCorners.map { RoomExport.xz(f.transform, $0) } }
        let gaps = GapFinder.gaps(floor: floors.max(by: { $0.count < $1.count }) ?? [], segs: walls + doors + windows + openings)
        DispatchQueue.main.async {
            self.gapCount = gaps.count
            self.liveMap.update(walls: walls, doors: doors, windows: windows, openings: openings, gaps: gaps)
            self.updateChecklist(walls: walls.count, doors: doors.count, windows: windows.count, openings: openings.count, items: room.objects.count, floor: !floors.isEmpty)
        }
    }
    func captureSession(_ session: RoomCaptureSession, didAdd room: CapturedRoom) { viewDelegate?.captureSession(session, didAdd: room) }
    func captureSession(_ session: RoomCaptureSession, didChange room: CapturedRoom) { viewDelegate?.captureSession(session, didChange: room) }
    func captureSession(_ session: RoomCaptureSession, didRemove room: CapturedRoom) { viewDelegate?.captureSession(session, didRemove: room) }
    func captureSession(_ session: RoomCaptureSession, didStartWith configuration: RoomCaptureSession.Configuration) { viewDelegate?.captureSession(session, didStartWith: configuration) }
    func captureSession(_ session: RoomCaptureSession, didEndWith data: CapturedRoomData, error: Error?) { viewDelegate?.captureSession(session, didEndWith: data, error: error) }
    func captureSession(_ session: RoomCaptureSession, didProvide instruction: RoomCaptureSession.Instruction) {
        viewDelegate?.captureSession(session, didProvide: instruction)
        DispatchQueue.main.async {
            self.lastInstruction = instruction; self.updateGuide()
            if instruction == .turnOnLight && !Torch.isOn && !self.lightOffByUser { Torch.set(true); Torch.show(self.lightButton) }
        }
    }

    /// Turns the light on by itself when the camera sees very little light (unless you switched it off).
    private func darkCheck() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self = self, self.scanning else { return }
            if !Torch.isOn, !self.lightOffByUser, let est = self.arSession.currentFrame?.lightEstimate, est.ambientIntensity < 250 {
                Torch.set(true); Torch.show(self.lightButton)
            }
            self.darkCheck()
        }
    }

    @objc private func lightTapped() {
        let on = !Torch.isOn
        Torch.set(on); lightOffByUser = !on; Torch.show(lightButton)
    }

    private func updateGuide() {
        let text: String
        switch lastInstruction {
        case .moveCloseToWall: text = "Move closer to the wall"
        case .moveAwayFromWall: text = "Step back from the wall"
        case .slowDown: text = "Slow down"
        case .turnOnLight: text = Torch.isOn ? "Still dark: turn on room lights if you can" : "Turn on more lights, or tap the 🔦 button"
        case .lowTexture: text = "Aim at a spot with more detail (edges, trim, furniture)"
        default: text = gapCount > 0 ? "Point at the orange gaps on the map to finish those walls" : tips[tipIndex % tips.count]
        }
        guide.text = "  \(text)  "
    }

    private func updateChecklist(walls: Int, doors: Int, windows: Int, openings: Int, items: Int, floor: Bool) {
        let closed = walls >= 3 && gapCount == 0
        checklist.text = [
            "  \(closed ? "✅" : "⬜️") Walls: \(walls)\(walls >= 3 ? (closed ? ", closed all the way around" : ", \(gapCount) gap\(gapCount == 1 ? "" : "s") (orange)") : "")  ",
            "  \(floor ? "✅" : "⬜️") Floor  ",
            "  🚪 Doors \(doors)   🪟 Windows \(windows)   Openings \(openings)  ",
            "  🛋 Items \(items)  ",
        ].joined(separator: "\n")
        updateGuide()
    }

    // RoomCaptureViewDelegate
    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool { true }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        if let error = error, processedResult.walls.isEmpty { finish(nil, error); return }
        result = processedResult
        scanning = false
        doneButton.configuration?.title = "Save room"
        doneButton.isEnabled = true
    }
}

/// Pick walls: aim the crosshair at a wall and tap Add wall, going around the room in order. Each wall is measured
/// as a straight line from three LiDAR points; corners are where one wall meets the next. Walls picked near a right
/// angle to the first wall are made exactly square, so nothing drifts.
final class WallPickViewController: UIViewController {
    var onFinish: (([String: Any]?) -> Void)?
    private let session: ARSession
    private let titleText: String
    private let sceneView = ARSCNView()
    private let info = UILabel()
    private let mini = MiniPlanView()
    private var walls: [(p: simd_float2, d: simd_float2)] = []
    private var marks: [SCNNode] = []
    private var items: [(kind: String, a: simd_float2, b: simd_float2)] = []
    private var pending: (kind: String, first: simd_float2)?
    private var ceilingY: Float?
    private var timer: Timer?
    private var finished = false
    private var buttons: [String: UIButton] = [:]
    private lazy var lightButton = Torch.button(self, #selector(lightTapped))
    private var lightOffByUser = false
    @objc private func lightTapped() { let on = !Torch.isOn; Torch.set(on); lightOffByUser = !on; Torch.show(lightButton) }

    init(session: ARSession, title: String) { self.session = session; self.titleText = title; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        sceneView.session = session
        sceneView.frame = view.bounds
        sceneView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(sceneView)

        let cross = UIView(frame: CGRect(x: 0, y: 0, width: 36, height: 36))
        cross.layer.borderColor = UIColor.systemYellow.cgColor
        cross.layer.borderWidth = 3
        cross.layer.cornerRadius = 18
        cross.isUserInteractionEnabled = false
        cross.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(cross)

        info.textColor = .white
        info.font = .boldSystemFont(ofSize: 17)
        info.numberOfLines = 0
        info.textAlignment = .center
        info.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        info.layer.cornerRadius = 10
        info.clipsToBounds = true
        mini.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        mini.layer.cornerRadius = 12
        mini.clipsToBounds = true

        let top = UIStackView(), bottom = UIStackView()
        top.spacing = 10; bottom.spacing = 10
        top.addArrangedSubview(button("Cancel", "cancel", filled: false))
        let title = UILabel(); title.text = titleText; title.textColor = .white; title.font = .boldSystemFont(ofSize: 18)
        top.addArrangedSubview(title)
        top.addArrangedSubview(button("Done", "done", filled: true))
        for (t, k) in [("Undo wall", "undo"), ("Door", "door"), ("Window", "window"), ("Opening", "opening"), ("Ceiling", "ceiling")] { bottom.addArrangedSubview(button(t, k, filled: false)) }
        let add = button("＋ Add wall", "wall", filled: true)

        for v in [info, mini, top, bottom, add, lightButton] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            cross.centerXAnchor.constraint(equalTo: view.centerXAnchor), cross.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            cross.widthAnchor.constraint(equalToConstant: 36), cross.heightAnchor.constraint(equalToConstant: 36),
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 12), top.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            info.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 12), info.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            info.widthAnchor.constraint(lessThanOrEqualTo: g.widthAnchor, multiplier: 0.9),
            mini.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16), mini.topAnchor.constraint(equalTo: info.bottomAnchor, constant: 12),
            mini.widthAnchor.constraint(equalToConstant: 220), mini.heightAnchor.constraint(equalToConstant: 220),
            add.centerXAnchor.constraint(equalTo: g.centerXAnchor), add.bottomAnchor.constraint(equalTo: bottom.topAnchor, constant: -14),
            lightButton.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -24), lightButton.centerYAnchor.constraint(equalTo: add.centerYAnchor),
            bottom.centerXAnchor.constraint(equalTo: g.centerXAnchor), bottom.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -16),
        ])
    }

    private func button(_ title: String, _ key: String, filled: Bool) -> UIButton {
        var c = filled ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
        c.title = title
        c.cornerStyle = .capsule
        c.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 18, bottom: 12, trailing: 18)
        if key == "wall" { c.contentInsets = NSDirectionalEdgeInsets(top: 18, leading: 34, bottom: 18, trailing: 34) }
        let b = UIButton(configuration: c, primaryAction: UIAction { [weak self] _ in self?.tapped(key) })
        buttons[key] = b
        return b
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { config.sceneReconstruction = .mesh }
        session.run(config)
        UIApplication.shared.isIdleTimerDisabled = true
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.refresh() }
        refresh()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        timer?.invalidate()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    // MARK: measuring

    private func ray(_ pt: CGPoint, _ align: ARRaycastQuery.TargetAlignment = .any) -> simd_float3? {
        for target in [ARRaycastQuery.Target.existingPlaneGeometry, .estimatedPlane] {
            if let q = sceneView.raycastQuery(from: pt, allowing: target, alignment: align), let r = session.raycast(q).first {
                let c = r.worldTransform.columns.3
                return simd_float3(c.x, c.y, c.z)
            }
        }
        return nil
    }
    private var center: CGPoint { CGPoint(x: sceneView.bounds.midX, y: sceneView.bounds.midY) }
    private func flat(_ p: simd_float3) -> simd_float2 { simd_float2(p.x, p.z) }

    /// A wall as a straight line on the floor plan: the point under the crosshair, and its direction from two
    /// points to either side of it on the same wall.
    private func measureWall() -> (p: simd_float2, d: simd_float2)? {
        let dx = sceneView.bounds.width * 0.15
        guard let c = ray(center, .vertical) ?? ray(center),
              let l = ray(CGPoint(x: center.x - dx, y: center.y), .vertical) ?? ray(CGPoint(x: center.x - dx, y: center.y)),
              let r = ray(CGPoint(x: center.x + dx, y: center.y), .vertical) ?? ray(CGPoint(x: center.x + dx, y: center.y)) else { return nil }
        let v = flat(r) - flat(l)
        guard simd_length(v) > 0.05 else { return nil }
        var d = simd_normalize(v)
        // square to the first wall when within 6°
        if let first = walls.first?.d {
            let a0 = atan2(first.y, first.x), a = atan2(d.y, d.x)
            let q = (a - a0) / (Float.pi / 2), k = q.rounded()
            if abs(q - k) * 90 < 6 { let s = a0 + k * Float.pi / 2; d = simd_float2(cos(s), sin(s)) }
        }
        return (flat(c), d)
    }

    private func corner(_ a: (p: simd_float2, d: simd_float2), _ b: (p: simd_float2, d: simd_float2)) -> simd_float2? {
        let den = a.d.x * b.d.y - a.d.y * b.d.x
        guard abs(den) > 0.17 else { return nil }   // nearly parallel
        let w = b.p - a.p, t = (w.x * b.d.y - w.y * b.d.x) / den
        return a.p + a.d * t
    }

    /// Corners in order: where each wall meets the next (and the last meets the first once there are 3 or more).
    private func corners(closed: Bool) -> [simd_float2] {
        let n = walls.count
        guard n >= 2 else { return [] }
        var out: [simd_float2] = []
        let pairs = closed && n >= 3 ? Array(0..<n) : Array(0..<(n - 1))
        for i in pairs { if let c = corner(walls[i], walls[(i + 1) % n]) { out.append(c) } }
        return out
    }

    private var floorY: Float {
        let planes = session.currentFrame?.anchors.compactMap { $0 as? ARPlaneAnchor }.filter { $0.alignment == .horizontal } ?? []
        let ys = planes.map { $0.transform.columns.3.y }
        if let cam = session.currentFrame?.camera.transform.columns.3.y, let low = ys.filter({ $0 < cam - 0.5 }).min() { return low }
        return (session.currentFrame?.camera.transform.columns.3.y ?? 1.4) - 1.4
    }

    private func refresh() {
        if !Torch.isOn, !lightOffByUser, let est = session.currentFrame?.lightEstimate, est.ambientIntensity < 250 { Torch.set(true) }
        Torch.show(lightButton)
        let what: String
        if let p = pending { what = "Now aim at the other side of the \(p.kind) and tap \(p.kind.capitalized)." }
        else if walls.isEmpty { what = "Aim the circle at a wall and tap ＋ Add wall. Then go around the room in order." }
        else { what = "\(walls.count) wall\(walls.count == 1 ? "" : "s"). Aim at the next wall around the room and tap ＋ Add wall." }
        var dist = ""
        if let c = ray(center), let cam = session.currentFrame?.camera.transform.columns.3 {
            let m = simd_distance(c, simd_float3(cam.x, cam.y, cam.z)); dist = String(format: "  ·  %.1f ft away", m * 3.28084)
        } else { dist = "  ·  move slowly so it can find the wall" }
        info.text = "  " + what + dist + "  "
        mini.walls = corners(closed: false); mini.closed = walls.count >= 3 ? corners(closed: true) : []
        mini.items = items.map { ($0.a, $0.b, $0.kind) }
        mini.setNeedsDisplay()
        buttons["undo"]?.isEnabled = !walls.isEmpty || !items.isEmpty
        buttons["done"]?.isEnabled = walls.count >= 3
    }

    private func mark(_ p: simd_float3, _ color: UIColor) {
        let n = SCNNode(geometry: SCNSphere(radius: 0.03)); n.geometry?.firstMaterial?.diffuse.contents = color
        n.position = SCNVector3(p.x, p.y, p.z); sceneView.scene.rootNode.addChildNode(n); marks.append(n)
    }

    private func tapped(_ key: String) {
        switch key {
        case "cancel": finish(nil)
        case "wall":
            guard let w = measureWall() else { flash("Couldn't find a flat wall there. Move a little closer and aim at a plain part of the wall."); return }
            if let last = walls.last, abs(last.d.x * w.d.y - last.d.y * w.d.x) < 0.17, simd_distance(last.p, w.p) < 0.3 { flash("That's the same wall as the last one."); return }
            walls.append(w)
            if let c = ray(center) { mark(c, .systemYellow) }
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "undo":
            if !items.isEmpty && pending == nil { items.removeLast() }
            else if !walls.isEmpty { walls.removeLast() }
            pending = nil
            if let m = marks.popLast() { m.removeFromParentNode() }
        case "door", "window", "opening":
            guard let c = ray(center) else { flash("Aim at the edge of the \(key) on the wall."); return }
            if let p = pending, p.kind == key { items.append((key, p.first, flat(c))); pending = nil; mark(c, .systemGreen) }
            else { pending = (key, flat(c)); mark(c, .systemGreen) }
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "ceiling":
            guard let c = ray(center, .horizontal) ?? ray(center) else { flash("Aim straight up at the ceiling."); return }
            ceilingY = c.y
            let inches = Int(((c.y - floorY) * 39.3701).rounded())
            flash("Ceiling height \(inches / 12)' \(inches % 12)\"")
        case "done": finish(build())
        default: break
        }
        refresh()
    }

    private func flash(_ text: String) {
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        present(a, animated: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { a.dismiss(animated: true) }
    }

    private func r(_ v: Float) -> Double { (Double(v) * 1000).rounded() / 1000 }
    private func pt(_ p: simd_float2) -> [Double] { [r(p.x), r(p.y)] }

    /// The room in the same form as an automatic scan.
    private func build() -> [String: Any]? {
        let cs = corners(closed: true)
        guard cs.count >= 3 else { return nil }
        let fy = floorY, h = max(1.8, (ceilingY ?? (fy + 2.4384)) - fy)
        var segs: [[String: Any]] = []
        for i in 0..<cs.count {
            let a = cs[i], b = cs[(i + 1) % cs.count]
            segs.append(["a": pt(a), "b": pt(b), "w": r(simd_distance(a, b)), "h": r(h), "y": r(fy + h / 2)])
        }
        var doors: [[String: Any]] = [], windows: [[String: Any]] = [], openings: [[String: Any]] = []
        for it in items {
            let s: [String: Any] = ["a": pt(it.a), "b": pt(it.b), "w": r(simd_distance(it.a, it.b)), "h": it.kind == "window" ? 1.2 : 2.03]
            if it.kind == "door" { doors.append(s) } else if it.kind == "window" { windows.append(s) } else { openings.append(s) }
        }
        return ["walls": segs, "doors": doors, "windows": windows, "openings": openings, "objects": [], "floors": [cs.map(pt)], "floorY": r(fy), "sections": [], "picked": true]
    }

    private func finish(_ room: [String: Any]?) {
        guard !finished else { return }
        finished = true
        Torch.set(false)
        for m in marks { m.removeFromParentNode() }
        dismiss(animated: true) { self.onFinish?(room) }
    }
}

/// The little live floor plan in the corner while picking walls.
final class MiniPlanView: UIView {
    var walls: [simd_float2] = []
    var closed: [simd_float2] = []
    var items: [(simd_float2, simd_float2, String)] = []
    override func draw(_ rect: CGRect) {
        let pts = (closed.isEmpty ? walls : closed) + items.flatMap { [$0.0, $0.1] }
        guard pts.count >= 2 else {
            let s = "Plan appears here" as NSString
            s.draw(at: CGPoint(x: 12, y: rect.midY - 8), withAttributes: [.foregroundColor: UIColor.white.withAlphaComponent(0.7), .font: UIFont.systemFont(ofSize: 14)])
            return
        }
        let xs = pts.map { $0.x }, ys = pts.map { $0.y }
        let w = max(xs.max()! - xs.min()!, 0.5), h = max(ys.max()! - ys.min()!, 0.5)
        let k = Float(min(rect.width, rect.height) - 30) / max(w, h)
        let ox = Float(rect.midX) - (xs.min()! + w / 2) * k, oy = Float(rect.midY) - (ys.min()! + h / 2) * k
        let P = { (p: simd_float2) in CGPoint(x: CGFloat(p.x * k + ox), y: CGFloat(p.y * k + oy)) }
        let path = UIBezierPath()
        let line = closed.isEmpty ? walls : closed
        path.move(to: P(line[0])); for p in line.dropFirst() { path.addLine(to: P(p)) }
        if !closed.isEmpty { path.close() }
        UIColor.white.setStroke(); path.lineWidth = 4; path.stroke()
        for (a, b, kind) in items {
            let q = UIBezierPath(); q.move(to: P(a)); q.addLine(to: P(b)); q.lineWidth = 5
            (kind == "door" ? UIColor.systemOrange : kind == "window" ? UIColor.systemBlue : UIColor.systemGray).setStroke(); q.stroke()
        }
    }
}

/// Stretches of the floor's edge with no wall, door, window or opening along them (same rule as the sketch).
enum GapFinder {
    static func dist(_ p: [Double], _ a: [Double], _ b: [Double]) -> Double {
        let dx = b[0] - a[0], dy = b[1] - a[1], L2 = max(dx * dx + dy * dy, 1e-9)
        let t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
        return hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])
    }
    static func gaps(floor: [[Double]], segs: [[String: Any]]) -> [([Double], [Double])] {
        guard floor.count >= 3 else { return [] }
        let lines: [([Double], [Double])] = segs.compactMap { s in
            guard let a = s["a"] as? [Double], let b = s["b"] as? [Double] else { return nil }; return (a, b) }
        var out: [([Double], [Double])] = []
        for i in 0..<floor.count {
            let a = floor[i], b = floor[(i + 1) % floor.count], L = hypot(b[0] - a[0], b[1] - a[1]), n = max(2, Int((L / 0.1).rounded(.up)))
            var run: ([Double], [Double])?
            for k in 0...n {
                let f = Double(k) / Double(n), p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
                let covered = lines.contains { dist(p, $0.0, $0.1) < 0.15 }
                if !covered { if run == nil { run = (p, p) } else { run!.1 = p } }
                if covered || k == n, let r = run {
                    if hypot(r.1[0] - r.0[0], r.1[1] - r.0[1]) >= 0.3 { out.append(r) }
                    run = nil
                }
            }
        }
        return out
    }
}

/// The live top-down map on the scan screen: walls white, doors orange, windows blue, gaps dashed orange.
final class LiveMapView: UIView {
    private var walls: [[String: Any]] = [], doors: [[String: Any]] = [], windows: [[String: Any]] = [], openings: [[String: Any]] = []
    private var gaps: [([Double], [Double])] = []
    func clear() { walls = []; doors = []; windows = []; openings = []; gaps = []; setNeedsDisplay() }
    func update(walls: [[String: Any]], doors: [[String: Any]], windows: [[String: Any]], openings: [[String: Any]], gaps: [([Double], [Double])]) {
        self.walls = walls; self.doors = doors; self.windows = windows; self.openings = openings; self.gaps = gaps; setNeedsDisplay()
    }
    private func ends(_ s: [String: Any]) -> ([Double], [Double])? { guard let a = s["a"] as? [Double], let b = s["b"] as? [Double] else { return nil }; return (a, b) }
    override func draw(_ rect: CGRect) {
        let segs = walls.compactMap(ends)
        guard !segs.isEmpty else {
            ("Walls appear here as they're found" as NSString).draw(in: rect.insetBy(dx: 14, dy: rect.height / 2 - 20), withAttributes: [.foregroundColor: UIColor.white.withAlphaComponent(0.75), .font: UIFont.systemFont(ofSize: 14)])
            return
        }
        let pts = segs.flatMap { [$0.0, $0.1] } + gaps.flatMap { [$0.0, $0.1] }
        let xs = pts.map { $0[0] }, ys = pts.map { $0[1] }
        let w = max(xs.max()! - xs.min()!, 1), h = max(ys.max()! - ys.min()!, 1), k = Double(min(rect.width, rect.height) - 28) / max(w, h)
        let ox = Double(rect.midX) - (xs.min()! + w / 2) * k, oy = Double(rect.midY) - (ys.min()! + h / 2) * k
        let P = { (p: [Double]) in CGPoint(x: p[0] * k + ox, y: p[1] * k + oy) }
        func stroke(_ list: [([Double], [Double])], _ color: UIColor, _ width: CGFloat, dash: Bool = false) {
            for (a, b) in list {
                let path = UIBezierPath(); path.move(to: P(a)); path.addLine(to: P(b)); path.lineWidth = width
                if dash { path.setLineDash([5, 4], count: 2, phase: 0) }
                color.setStroke(); path.stroke()
            }
        }
        stroke(segs, .white, 4)
        stroke(openings.compactMap(ends), .systemGray, 5)
        stroke(doors.compactMap(ends), .systemOrange, 6)
        stroke(windows.compactMap(ends), .systemBlue, 5)
        stroke(gaps, .systemOrange, 3, dash: true)
    }
}

/// The camera flash as a steady light while scanning a dark room.
enum Torch {
    static var device: AVCaptureDevice? { AVCaptureDevice.default(for: .video) }
    static var available: Bool { device?.hasTorch ?? false }
    static var isOn: Bool { device?.torchMode == .on }
    static func set(_ on: Bool) {
        guard let d = device, d.hasTorch else { return }
        do {
            try d.lockForConfiguration()
            if on { try d.setTorchModeOn(level: min(0.8, AVCaptureDevice.maxAvailableTorchLevel)) } else { d.torchMode = .off }
            d.unlockForConfiguration()
        } catch { }
    }
    /// A round button that switches the light; `userChoice` remembers if you turned it off yourself.
    static func button(_ target: Any, _ action: Selector) -> UIButton {
        var c = UIButton.Configuration.gray()
        c.image = UIImage(systemName: "flashlight.off.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 22, weight: .semibold))
        c.cornerStyle = .capsule
        c.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 14, bottom: 14, trailing: 14)
        let b = UIButton(configuration: c)
        b.addTarget(target, action: action, for: .touchUpInside)
        b.isHidden = !available
        return b
    }
    static func show(_ b: UIButton) {
        b.configuration?.image = UIImage(systemName: isOn ? "flashlight.on.fill" : "flashlight.off.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 22, weight: .semibold))
        b.configuration?.baseBackgroundColor = isOn ? .systemYellow : nil
        b.configuration?.baseForegroundColor = isOn ? .black : nil
    }
}

/// Turns a scanned room into plain numbers for the tracker page: a top-down (x, z) view in meters.
enum RoomExport {
    static func r(_ v: Float) -> Double { (Double(v) * 1000).rounded() / 1000 }
    static func xz(_ t: simd_float4x4, _ p: simd_float3) -> [Double] {
        let w = t * simd_float4(p.x, p.y, p.z, 1)
        return [r(w.x), r(w.z)]
    }
    static func segment(_ s: CapturedRoom.Surface) -> [String: Any] {
        let half = s.dimensions.x / 2
        return [
            "a": xz(s.transform, simd_float3(-half, 0, 0)),
            "b": xz(s.transform, simd_float3(half, 0, 0)),
            "w": r(s.dimensions.x),
            "h": r(s.dimensions.y),
            "y": r(s.transform.columns.3.y),
        ]
    }
    static func room(_ room: CapturedRoom) -> [String: Any] {
        var doors: [[String: Any]] = [], windows: [[String: Any]] = [], openings: [[String: Any]] = []
        for d in room.doors {
            var s = segment(d)
            if case .door(let isOpen) = d.category { s["open"] = isOpen }
            doors.append(s)
        }
        for w in room.windows { windows.append(segment(w)) }
        for o in room.openings { openings.append(segment(o)) }
        let objects: [[String: Any]] = room.objects.map { o in
            let hx = o.dimensions.x / 2, hz = o.dimensions.z / 2
            let corners = [simd_float3(-hx, 0, -hz), simd_float3(hx, 0, -hz), simd_float3(hx, 0, hz), simd_float3(-hx, 0, hz)].map { xz(o.transform, $0) }
            return ["type": String(describing: o.category), "corners": corners, "h": r(o.dimensions.y), "y": r(o.transform.columns.3.y - o.dimensions.y / 2)]
        }
        let floors: [[[Double]]] = room.floors.map { f in f.polygonCorners.map { xz(f.transform, $0) } }
        let floorY = room.floors.first.map { r($0.transform.columns.3.y) } ?? room.walls.map { r($0.transform.columns.3.y - $0.dimensions.y / 2) }.min() ?? 0
        let sections: [[String: Any]] = room.sections.map { s in
            ["label": String(describing: s.label), "at": [r(s.center.x), r(s.center.z)]]
        }
        return [
            "walls": room.walls.map(segment),
            "doors": doors, "windows": windows, "openings": openings,
            "objects": objects, "floors": floors, "floorY": floorY, "sections": sections,
        ]
    }
}
