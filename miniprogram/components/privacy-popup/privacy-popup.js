/**
 * 隐私协议弹窗组件
 * 用于微信小程序隐私协议合规（2023 年 9 月起强制要求）
 * 通过 app.js 中的 wx.onNeedPrivacyAuthorization 监听触发
 */
const app = getApp()

Component({
  properties: {
    /** 是否显示弹窗 */
    visible: {
      type: Boolean,
      value: false
    }
  },

  data: {
    /** 是否同意协议条款 */
    agreed: false
  },

  lifetimes: {
    attached() {
      // 向 app 注册本组件实例，便于 app 层驱动显示
      if (app) {
        app._privacyComponent = this
      }
    },
    detached() {
      if (app && app._privacyComponent === this) {
        app._privacyComponent = null
      }
    }
  },

  methods: {
    /** 切换同意勾选 */
    toggleAgree() {
      this.setData({ agreed: !this.data.agreed })
    },

    /** 用户点击「同意并继续」 */
    onAgree() {
      if (!this.data.agreed) {
        wx.showToast({ title: '请先阅读并同意隐私政策', icon: 'none' })
        return
      }

      // 调用隐私授权 resolve，允许隐私 API 调用继续进行
      if (app && typeof app._privacyResolve === 'function') {
        app._privacyResolve({
          event: 'agree',
          buttonId: 'agree-btn'
        })
        app._privacyResolve = null
      }

      // 记录同意状态到本地
      wx.setStorageSync('privacyAgreed', true)

      this.setData({ visible: false, agreed: false })

      // 触发父页面事件
      this.triggerEvent('agree')
    },

    /** 用户点击「暂不同意」*/
    onDisagree() {
      if (app && typeof app._privacyResolve === 'function') {
        app._privacyResolve({
          event: 'disagree',
          buttonId: 'disagree-btn'
        })
        app._privacyResolve = null
      }

      this.setData({ visible: false, agreed: false })
      this.triggerEvent('disagree')
    },

    /** 查看隐私政策详情 */
    onViewPolicy() {
      wx.navigateTo({
        url: '/pages/login/login?action=privacy'
      })
    }
  }
})
