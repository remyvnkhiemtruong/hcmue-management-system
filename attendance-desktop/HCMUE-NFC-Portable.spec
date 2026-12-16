# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_submodules

hidden_imports = (
    collect_submodules('desktop_app')
    + [
        'auto_updater',
        'PyQt6.QtSvg',
        'PyQt6.QtSvgWidgets',
        'smartcard',
        'smartcard.System',
        'smartcard.util',
        'smartcard.scard',
        'smartcard.pcsc',
        'smartcard.pcsc.PCSCReader',
        'smartcard.pcsc.PCSCContext',
        'smartcard.pcsc.PCSCCardConnection',
        'serial',
        'serial.tools',
        'serial.tools.list_ports',
        'serial.tools.list_ports_windows',
        'serial.tools.list_ports_posix',
    ]
)

a = Analysis(
    ['hcmue_nfc_portable.py'],
    pathex=['.'],
    binaries=[],
    datas=[('assets', 'assets')],
    hiddenimports=hidden_imports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tkinter',
        '_tkinter',
        'wx',
        'PyQt6.QtWebEngine',
        'PyQt6.QtWebEngineCore',
        'PyQt6.QtWebEngineWidgets',
        'PyQt6.Qt3DCore',
        'PyQt6.QtMultimedia',
        'PyQt6.QtQml',
        'PyQt6.QtQuick',
        'setuptools',
        'pkg_resources',
        'matplotlib',
        'numpy',
        'scipy',
        'pandas',
    ],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='HCMUE-NFC-Portable',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['assets/logo_hcmue.ico'],
)
