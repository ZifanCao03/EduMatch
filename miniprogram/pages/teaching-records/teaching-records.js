const db = wx.cloud.database()

Page({
  data: {
    statusBarHeight: 20,
    records: [],
    loading: true,
    hasMore: true,
    pageSize: 10
  },

  onLoad() {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadRecords()
  },

  /* ========== 加载授课记录 ========== */
  loadRecords() {
    this.setData({ loading: true })

    const app = getApp()
    const openid = app.globalData.openid || wx.getStorageSync('openid')
    if (!openid) {
      this.setData({ loading: false })
      return
    }

    /* 先获取用户 _id */
    db.collection('users')
      .where({ _openid: openid })
      .limit(1)
      .get()
      .then(userRes => {
        if (!userRes.data || userRes.data.length === 0) {
          this.setData({ loading: false, records: [] })
          return
        }
        const userId = userRes.data[0]._id

        /* 查询该学生的订单：状态为 已完成/进行中/已结束 */
        db.collection('orders')
          .where({
            studentId: userId
          })
          .orderBy('created_at', 'desc')
          .limit(this.data.pageSize)
          .get()
          .then(orderRes => {
            const records = (orderRes.data || []).map(order => ({
              _id: order._id,
              title: order.title || '家教订单',
              subject: order.subject || order.subjects ? (order.subjects || []).join('、') : '-',
              grade: order.grade || order.grades ? (order.grades || []).join('、') : '-',
              time: order.teach_time || order.time || '-',
              address: order.address || order.location ? (order.location.address || '') : '-',
              price: order.price || order.hourly_rate || '-',
              status: order.status || 'unknown',
              statusLabel: this.getStatusLabel(order.status),
              statusColor: this.getStatusColor(order.status),
              created_at: order.created_at
            }))
            this.setData({
              records,
              loading: false,
              hasMore: records.length >= this.data.pageSize
            })
          })
          .catch(err => {
            console.error('加载授课记录失败：', err)
            this.setData({ loading: false })
          })
      })
      .catch(err => {
        console.error('查询用户失败：', err)
        this.setData({ loading: false })
      })
  },

  /* ========== 状态映射 ========== */
  getStatusLabel(status) {
    const map = {
      'completed': '已完成',
      'ongoing': '进行中',
      'ended': '已结束',
      'cancelled': '已取消',
      'matched': '已匹配',
      'pending': '待匹配'
    }
    return map[status] || status || '-'
  },

  getStatusColor(status) {
    const map = {
      'completed': '#059669',
      'ongoing': '#4f46e5',
      'ended': '#8E8E93',
      'cancelled': '#DC2626',
      'matched': '#D97706',
      'pending': '#8E8E93'
    }
    return map[status] || '#8E8E93'
  },

  /* ========== 格式化时间 ========== */
  formatTime(date) {
    if (!date) return '-'
    const d = new Date(date)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  },

  /* ========== 跳转订单详情 ========== */
  onRecordTap(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${id}` })
  },

  /* ========== 导航 ========== */
  onBack() {
    wx.navigateBack()
  }
})
