const db = wx.cloud.database()

Page({
  data: {
    notifications: [],
    loading: true,
    refreshing: false
  },

  onLoad() {
    const app = getApp()
    this._openid = app.globalData.openid || wx.getStorageSync('openid') || ''
    this.loadNotifications()
  },

  onShow() {
    this.loadNotifications()
  },

  /* ========== 加载通知列表 ========== */
  loadNotifications() {
    this.setData({ loading: true })
    if (!this._openid) {
      this.setData({ loading: false, refreshing: false })
      return
    }

    db.collection('notifications')
      .where({ _openid: this._openid })
      .orderBy('created_at', 'desc')
      .get()
      .then(res => {
        const list = (res.data || []).map(item => this.formatNotify(item))
        this.setData({
          notifications: list,
          loading: false,
          refreshing: false
        })
      })
      .catch(err => {
        console.error('加载消息列表失败：', err)
        wx.showToast({ title: '加载失败', icon: 'none' })
        this.setData({ loading: false, refreshing: false })
      })
  },

  /* ========== 格式化单条通知 ========== */
  formatNotify(item) {
    return {
      ...item,
      timeText: this.formatTime(item.created_at)
    }
  },

  /* ========== 时间格式化 ========== */
  formatTime(timestamp) {
    if (!timestamp) return ''

    const now = Date.now()
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp)
    const diff = now - date.getTime()

    // 1 分钟内
    if (diff < 60 * 1000) return '刚刚'

    // 1 小时内
    if (diff < 60 * 60 * 1000) {
      return Math.floor(diff / (60 * 1000)) + ' 分钟前'
    }

    // 今天内
    const today = new Date()
    if (date.toDateString() === today.toDateString()) {
      const hours = date.getHours().toString().padStart(2, '0')
      const minutes = date.getMinutes().toString().padStart(2, '0')
      return '今天 ' + hours + ':' + minutes
    }

    // 昨天
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    if (date.toDateString() === yesterday.toDateString()) {
      const hours = date.getHours().toString().padStart(2, '0')
      const minutes = date.getMinutes().toString().padStart(2, '0')
      return '昨天 ' + hours + ':' + minutes
    }

    // 更早
    const year = date.getFullYear()
    const month = (date.getMonth() + 1).toString().padStart(2, '0')
    const day = date.getDate().toString().padStart(2, '0')
    const hours = date.getHours().toString().padStart(2, '0')
    const minutes = date.getMinutes().toString().padStart(2, '0')

    if (year === today.getFullYear()) {
      return month + '-' + day + ' ' + hours + ':' + minutes
    }
    return year + '-' + month + '-' + day + ' ' + hours + ':' + minutes
  },

  /* ========== 下拉刷新 ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.loadNotifications()
  },

  /* ========== 点击通知卡片：标记已读 ========== */
  onTapNotify(e) {
    const { index } = e.currentTarget.dataset
    const item = this.data.notifications[index]
    if (!item) return

    // 已读的无需再处理
    if (item.read) return

    // 乐观更新 UI
    const key = 'notifications[' + index + '].read'
    this.setData({ [key]: true })

    // 更新云数据库
    db.collection('notifications')
      .doc(item._id)
      .update({
        data: { read: true }
      })
      .then(() => {
        console.log('通知标记已读成功：', item._id)
      })
      .catch(err => {
        console.error('标记已读失败：', err)
        // 回滚 UI
        this.setData({ [key]: false })
      })
  }
})
