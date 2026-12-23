# Copyright (C) 2026 OpenWrt TPAC contributors
include $(TOPDIR)/rules.mk

PKG_VERSION:=0.1.0~alpha1
PKG_RELEASE:=3
PKG_LICENSE:=GPL-3.0-only AND Apache-2.0
PKG_MAINTAINER:=OpenWrt TPAC contributors

LUCI_TITLE:=Local wireless floor planning for TPAC
LUCI_DEPENDS:=+luci-app-tpac
LUCI_PKGARCH:=all
LUCI_MINIFY_JS:=0
LUCI_MINIFY_CSS:=0

include $(TOPDIR)/feeds/luci/luci.mk
