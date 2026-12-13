package main

import (
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	registerClass   = user32.NewProc("RegisterClassExW")
	createWindow    = user32.NewProc("CreateWindowExW")
	defWindowProc   = user32.NewProc("DefWindowProcW")
	getMessage      = user32.NewProc("GetMessageW")
	translate       = user32.NewProc("TranslateMessage")
	dispatch        = user32.NewProc("DispatchMessageW")
	postMessage     = user32.NewProc("PostMessageW")
	registerMessage = user32.NewProc("RegisterWindowMessageW")
	createMenu      = user32.NewProc("CreatePopupMenu")
	appendMenu      = user32.NewProc("AppendMenuW")
	trackMenu       = user32.NewProc("TrackPopupMenu")
	destroyMenu     = user32.NewProc("DestroyMenu")
	cursorPos       = user32.NewProc("GetCursorPos")
	setForeground   = user32.NewProc("SetForegroundWindow")
	findWindow      = user32.NewProc("FindWindowW")
	isIconic        = user32.NewProc("IsIconic")
	showWindow      = user32.NewProc("ShowWindow")
	iconFromBits    = user32.NewProc("CreateIconFromResourceEx")
	messageBox      = user32.NewProc("MessageBoxW")
	notifyIcon      = shell32.NewProc("Shell_NotifyIconW")
	moduleHandle    = kernel32.NewProc("GetModuleHandleW")
	createMutex     = kernel32.NewProc("CreateMutexW")
)

type wndClass struct {
	size, style                        uint32
	wndProc                            uintptr
	clsExtra, wndExtra                 int32
	instance, icon, cursor, background uintptr
	menuName, className                *uint16
	iconSmall                          uintptr
}

type notifyData struct {
	size                uint32
	wnd                 uintptr
	id, flags, callback uint32
	icon                uintptr
	tip                 [128]uint16
	state, stateMask    uint32
	info                [256]uint16
	version             uint32
	infoTitle           [64]uint16
	infoFlags           uint32
	guid                [16]byte
	balloonIcon         uintptr
}

type point struct{ x, y int32 }

type winMsg struct {
	wnd            uintptr
	message        uint32
	wParam, lParam uintptr
	time           uint32
	pt             point
	private        uint32
}

// The build fails if these no longer match the sizes Windows expects on 64-bit.
var (
	_ [80]byte  = [unsafe.Sizeof(wndClass{})]byte{}
	_ [976]byte = [unsafe.Sizeof(notifyData{})]byte{}
	_ [48]byte  = [unsafe.Sizeof(winMsg{})]byte{}
)

const trayCallback = 0x8001 // WM_APP + 1

var tray notifyData

func text(s string) *uint16 {
	p, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		p, _ = syscall.UTF16PtrFromString("?")
	}
	return p
}

var instanceMutex, appMutex uintptr

// firstInstance is false when the app is already running for this user.
func firstInstance() bool {
	h, _, err := createMutex.Call(0, 0, uintptr(unsafe.Pointer(text(`Local\GitHubAccountManager`))))
	instanceMutex = h                // held until the process ends
	return err != syscall.Errno(183) // ERROR_ALREADY_EXISTS
}

// appFirstInstance is false when the Repodeck desktop app is already running for this user.
func appFirstInstance() bool {
	h, _, err := createMutex.Call(0, 0, uintptr(unsafe.Pointer(text(`Local\Repodeck`))))
	appMutex = h                     // held until the process ends
	return err != syscall.Errno(183) // ERROR_ALREADY_EXISTS
}

// focusTitled brings the window with this title to the front. A window that was hidden (closed to the tray) is shown again.
func focusTitled(title string) bool {
	h, _, _ := findWindow.Call(0, uintptr(unsafe.Pointer(text(title))))
	if h == 0 {
		return false
	}
	if min, _, _ := isIconic.Call(h); min != 0 {
		showWindow.Call(h, 9) // SW_RESTORE
	} else {
		showWindow.Call(h, 5) // SW_SHOW
	}
	setForeground.Call(h)
	return true
}

// focusWindow brings the old Edge window to the front.
func focusWindow() bool { return focusTitled("GitHub Account Manager") }

// focusApp brings the Repodeck window to the front, even when it was hidden.
func focusApp() bool { return focusTitled(appWindowTitle) }

func showMenu(wnd uintptr, open, quit func()) {
	fail := func(err error) {
		messageBox.Call(0, uintptr(unsafe.Pointer(text(err.Error()))), uintptr(unsafe.Pointer(text(trayTitle()))), 0x10)
	}
	var items []trayItem
	var rtl bool
	if nativeMode.Load() {
		items, rtl = nativeTrayMenu(open, quit, fail)
	} else {
		items, rtl = trayMenu(open, quit, fail)
	}
	menu, _, _ := createMenu.Call()
	if menu == 0 {
		return
	}
	defer destroyMenu.Call(menu)
	for i, it := range items {
		flags, label := uintptr(0), uintptr(unsafe.Pointer(text(strings.ReplaceAll(it.Label, "&", "&&"))))
		if it.Action == nil {
			flags, label = 0x800, 0 // separator
		} else if it.Checked {
			flags = 0x8
		}
		if it.Disabled {
			flags |= 0x3 // MF_GRAYED | MF_DISABLED
		}
		appendMenu.Call(menu, flags, uintptr(i+1), label)
	}
	var p point
	cursorPos.Call(uintptr(unsafe.Pointer(&p)))
	setForeground.Call(wnd)              // otherwise the menu does not close on outside clicks
	flags := uintptr(0x100 | 0x80 | 0x2) // return command, no notify, right button
	if rtl {
		flags |= 0x8000
	}
	n, _, _ := trackMenu.Call(menu, flags, uintptr(p.x), uintptr(p.y), 0, wnd, 0)
	postMessage.Call(wnd, 0, 0, 0)
	if i := int(n) - 1; i >= 0 && i < len(items) && items[i].Action != nil {
		go items[i].Action()
	}
}

// startTray shows the icon near the clock. It reports false if Windows refused.
func startTray(open, quit func()) bool {
	ready := make(chan bool, 1)
	go func() {
		runtime.LockOSThread() // a window and its messages belong to one thread
		instance, _, _ := moduleHandle.Call(0)
		taskbarCreated, _, _ := registerMessage.Call(uintptr(unsafe.Pointer(text("TaskbarCreated"))))
		proc := syscall.NewCallback(func(wnd, message, wParam, lParam uintptr) uintptr {
			switch {
			case message == trayCallback:
				switch lParam & 0xffff {
				case 0x202, 0x203: // left click, double click
					go open()
				case 0x205: // right click
					showMenu(wnd, open, quit)
				}
				return 0
			case message == taskbarCreated: // Explorer restarted
				notifyIcon.Call(0, uintptr(unsafe.Pointer(&tray)))
				return 0
			}
			r, _, _ := defWindowProc.Call(wnd, message, wParam, lParam)
			return r
		})
		class := wndClass{wndProc: proc, instance: instance, className: text("ghm-tray")}
		class.size = uint32(unsafe.Sizeof(class))
		registerClass.Call(uintptr(unsafe.Pointer(&class)))
		wnd, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(class.className)), uintptr(unsafe.Pointer(class.className)),
			0, 0, 0, 0, 0, 0, 0, instance, 0)
		icon := trayIcon(false)
		tray = notifyData{wnd: wnd, id: 1, flags: 0x1 | 0x2 | 0x4, callback: trayCallback, icon: icon}
		tray.size = uint32(unsafe.Sizeof(tray))
		tip, _ := syscall.UTF16FromString(trayTitle() + " " + version)
		copy(tray.tip[:], tip)
		ok := uintptr(0)
		if wnd != 0 && icon != 0 {
			ok, _, _ = notifyIcon.Call(0, uintptr(unsafe.Pointer(&tray))) // NIM_ADD
		}
		ready <- ok != 0
		if ok == 0 {
			return
		}
		var m winMsg
		for {
			r, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
			if int32(r) <= 0 {
				return
			}
			translate.Call(uintptr(unsafe.Pointer(&m)))
			dispatch.Call(uintptr(unsafe.Pointer(&m)))
		}
	}()
	return <-ready
}

// trayIcon builds (once) and returns the icon handle, plain or with the alert dot.
func trayIcon(alert bool) uintptr {
	i := 0
	if alert {
		i = 1
	}
	if icons[i] == 0 {
		bits := iconPNG(alert)
		icons[i], _, _ = iconFromBits.Call(uintptr(unsafe.Pointer(&bits[0])), uintptr(len(bits)), 1, 0x00030000, 32, 32, 0)
	}
	return icons[i]
}

var icons [2]uintptr

var trayMu sync.Mutex // the icon data is changed from several places

// showBalloon shows a small Windows notice near the clock. It holds no buttons, a token or a private file name.
func showBalloon(kind, title, msg string) {
	trayMu.Lock()
	defer trayMu.Unlock()
	if tray.wnd == 0 {
		return
	}
	n := tray
	n.flags = 0x10 // NIF_INFO
	copyUTF16(n.info[:], msg)
	copyUTF16(n.infoTitle[:], title)
	n.infoFlags = 1 // NIIF_INFO
	switch kind {
	case "warn":
		n.infoFlags = 2
	case "danger":
		n.infoFlags = 3
	}
	notifyIcon.Call(1, uintptr(unsafe.Pointer(&n))) // NIM_MODIFY
}

// copyUTF16 fills a fixed Windows text field, leaving room for the closing zero.
func copyUTF16(dst []uint16, s string) {
	u, err := syscall.UTF16FromString(s)
	if err != nil {
		u = []uint16{'?', 0}
	}
	if len(u) > len(dst) {
		u = append(u[:len(dst)-1], 0)
	}
	copy(dst, u)
}

// setTrayAlert shows or hides the small dot on the icon.
func setTrayAlert(on bool) {
	trayMu.Lock()
	defer trayMu.Unlock()
	if tray.wnd == 0 {
		return
	}
	if icon := trayIcon(on); icon != 0 {
		tray.icon = icon
		notifyIcon.Call(1, uintptr(unsafe.Pointer(&tray))) // NIM_MODIFY
	}
}

func removeTray() {
	if tray.wnd != 0 {
		notifyIcon.Call(2, uintptr(unsafe.Pointer(&tray))) // NIM_DELETE
	}
}
