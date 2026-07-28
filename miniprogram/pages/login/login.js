/**
 * 登录页面
 * 微信手机号一键登录 + 隐私协议合规
 * 流程：检查缓存 → 已登录则跳主页 / 未登录则展示登录 UI
 */
const app = getApp()

Page({
  data: {
    logging: false,
    showPrivacy: false,
    privacyMode: 'popup'
  },

  onLoad(options) {
    if (options.action === 'privacy') {
      this.setData({ privacyMode: 'detail' })
      return
    }

    // 已登录 → 直接进主页
    if (app.globalData.userInfo || wx.getStorageSync('userInfo')) {
      wx.switchTab({ url: '/pages/home/home' })
    }
  },

  onShow() {
    const token = wx.getStorageSync('loginToken')
    const userInfo = wx.getStorageSync('userInfo')
    if (token && userInfo) {
      if (!app.globalData.userInfo) {
        app.globalData.userInfo = userInfo
      }
      wx.switchTab({ url: '/pages/home/home' })
    }
  },

  /* ========== 手机号登录 ========== */
  onGetPhoneNumber(e) {
    if (e.detail.errMsg !== 'getPhoneNumber:ok') {
      wx.showToast({ title: '需要授权手机号才能登录', icon: 'none' })
      return
    }

    this.setData({ logging: true })
    this._doLogin({
      code: e.detail.code,
      cloudID: e.detail.cloudID
    })
  },

  /* ========== 微信登录（不获取手机号） ========== */
  onWechatLogin() {
    this.setData({ logging: true })
    this._doLogin({})
  },

  /* ========== 通用登录流程 ========== */
  _doLogin(phoneData) {
    wx.login({
      success: (loginRes) => {
        if (!loginRes.code) {
          this._loginFail('登录凭证获取失败')
          return
        }

        const cloudParams = { wxCode: loginRes.code }
        if (phoneData.code) {
          cloudParams.code = phoneData.code
        }
        if (phoneData.cloudID) {
          cloudParams.cloudID = phoneData.cloudID
        }

        wx.cloud.callFunction({
          name: 'userLogin',
          data: cloudParams
        }).then(res => {
          this._handleLoginSuccess(res.result)
        }).catch(err => {
          console.error('userLogin 云函数调用失败:', err)
          this._loginFail('登录失败，请重试')
        })
      },
      fail: () => {
        this._loginFail('微信登录失败，请检查网络')
      }
    })
  },

  /* ========== 登录成功处理 ========== */
  _handleLoginSuccess(result) {
    if (!result || !result.openid) {
      this._loginFail('登录返回数据异常')
      return
    }

    const { openid, phoneNumber, userId } = result

    const userInfo = {
      _id: userId,
      _openid: openid,
      phoneNumber: phoneNumber || '',
      role: 'teacher'
    }

    // 全局状态
    app.globalData.openid = openid
    app.globalData.userInfo = userInfo
    app.globalData.loginToken = openid

    // 持久化缓存
    wx.setStorageSync('loginToken', openid)
    wx.setStorageSync('userInfo', userInfo)
    wx.setStorageSync('openid', openid)

    this.setData({ logging: false })

    if (result.isNew) {
      wx.showToast({ title: '欢迎加入EduMatch！', icon: 'none', duration: 2000 })
    }

    setTimeout(() => {
      wx.switchTab({ url: '/pages/home/home' })
    }, result.isNew ? 2000 : 600)
  },

  _loginFail(msg) {
    this.setData({ logging: false })
    wx.showToast({ title: msg, icon: 'none' })
  },

  /* ========== 隐私协议 ========== */
  onViewPrivacy() {
    this.setData({ showPrivacy: true })
  },

  onPrivacyAgree() {
    console.log('隐私协议已同意')
  },

  onPrivacyDisagree() {
    wx.showToast({ title: '需要同意隐私政策才能使用', icon: 'none' })
  },

  onClosePrivacy() {
    this.setData({ showPrivacy: false })
  },

  /* ========== 返回（从隐私详情切回登录视图）========== */
  onBack() {
    this.setData({ privacyMode: 'popup' })
  }
})
