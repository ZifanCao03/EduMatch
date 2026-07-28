const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    /* 会话列表 */
    conversations: [],
    loading: true,
    refreshing: false,

    /* 搜索 */
    searchText: '',
    showSearch: false
  },

  onLoad() {
    this._openid = wx.getStorageSync('openid') || ''
    this.loadConversations()
  },

  onShow() {
    if (!this._openid) {
      this._openid = wx.getStorageSync('openid') || ''
    }
    this.loadConversations()
  },

  /* ========== 加载会话列表（按当前学生过滤） ========== */
  loadConversations() {
    if (!this._openid) {
      this.setData({ loading: false })
      return
    }
    this.setData({ loading: true })

    // 获取当前学生的意向记录，按 order_id 聚合为会话
    db.collection('intentions')
      .where({ student_id: this._openid })
      .orderBy('created_at', 'desc')
      .limit(50)
      .get()
      .then(res => {
        const convMap = {}
        res.data.forEach(item => {
          const orderId = item.order_id || 'unknown'
          if (!convMap[orderId]) {
            convMap[orderId] = {
              orderId: orderId,
              subject: item.order_subject || item.subject || '未知科目',
              grade: item.order_grade || item.grade || '',
              status: item.status || 'in_progress',
              students: [],
              lastMessage: item.remark || '',
              lastTime: item.created_at,
              unread: item.status === 'in_progress' ? 1 : 0
            }
          }
          convMap[orderId].students.push({
            id: item._id,
            name: item.student_name || '学生',
            phone: item.student_phone || '',
            status: item.status
          })
          // 取最新时间
          if (item.created_at > convMap[orderId].lastTime) {
            convMap[orderId].lastTime = item.created_at
            convMap[orderId].lastMessage = item.remark || ''
          }
        })

        const conversations = Object.values(convMap).map(c => ({
          ...c,
          timeText: this.formatTime(c.lastTime),
          studentCount: c.students.length,
          statusLabel: this.getStatusLabel(c.status)
        }))

        this.setData({ conversations, loading: false, refreshing: false })
      })
      .catch(err => {
        console.error('加载会话失败：', err)
        this.setData({ loading: false, refreshing: false })
      })
  },

  /* ========== 下拉刷新 ========== */
  onRefresh() {
    this.setData({ refreshing: true })
    this.loadConversations()
    setTimeout(() => this.setData({ refreshing: false }), 800)
  },

  /* ========== 搜索 ========== */
  onToggleSearch() {
    this.setData({
      showSearch: !this.data.showSearch,
      searchText: ''
    })
  },

  onSearchInput(e) {
    this.setData({ searchText: e.detail.value })
  },

  /* ========== 进入会话详情 ========== */
  onConvTap(e) {
    const conv = e.currentTarget.dataset.conv
    wx.showModal({
      title: `${conv.subject} · ${conv.grade}`,
      content: `共 ${conv.studentCount} 位学生表达了意向\n\n实时聊天功能开发中，届时将支持文字、语音沟通`,
      confirmText: '知道了',
      showCancel: false
    })
  },

  /* ========== 快速联系 ========== */
  onQuickContact(e) {
    const conv = e.currentTarget.dataset.conv
    wx.showActionSheet({
      itemList: ['拨打电话', '复制微信号', '发送模板消息'],
      success: (res) => {
        const actions = ['call', 'copy', 'message']
        const action = actions[res.tapIndex]
        wx.showToast({ title: `${action}功能开发中`, icon: 'none' })
      }
    })
  },

  /* ========== 过滤后的列表 ========== */
  getFilteredConversations() {
    const { conversations, searchText } = this.data
    if (!searchText.trim()) return conversations
    const keyword = searchText.trim().toLowerCase()
    return conversations.filter(c =>
      (c.subject || '').toLowerCase().includes(keyword) ||
      (c.grade || '').toLowerCase().includes(keyword) ||
      (c.lastMessage || '').toLowerCase().includes(keyword)
    )
  },

  /* ========== 状态映射 ========== */
  getStatusLabel(status) {
    const map = {
      in_progress: '进行中',
      completed: '已出单',
      cancelled: '已取消'
    }
    return map[status] || '进行中'
  },

  /* ========== 工具 ========== */
  formatTime(date) {
    if (!date) return ''
    const d = new Date(date)
    const now = Date.now()
    const diff = now - d.getTime()
    const min = Math.floor(diff / 60000)
    const hour = Math.floor(diff / 3600000)
    const day = Math.floor(diff / 86400000)

    if (min < 1) return '刚刚'
    if (min < 60) return `${min}分钟前`
    if (hour < 24) return `${hour}小时前`
    if (day < 7) return `${day}天前`
    return `${d.getMonth() + 1}/${d.getDate()}`
  }
})
