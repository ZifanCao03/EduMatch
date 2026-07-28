const db = wx.cloud.database()

Page({
  data: {
    statusBarHeight: 20,

    /* 常见问题列表 */
    faqList: [
      { id: 1, q: '如何接单？', a: '在首页浏览可接订单，点击"我要接单"即可表达意向。中介确认后，订单状态会更新，你可在"我的订单"中查看。', open: false },
      { id: 2, q: '薪资如何结算？', a: '授课完成后，薪资由中介统一结算。不同订单的薪资标准不同，请在接单前确认订单中的薪资信息。', open: false },
      { id: 3, q: '如何修改个人画像？', a: '进入"我的" → "个人画像"，可以编辑你的学校、专业、教学能力、求职意向等信息。完善个人画像可以提高匹配成功率。', open: false },
      { id: 4, q: '认证需要什么材料？', a: '认证中心提供两种认证方式：① 学生证认证（必须）：上传学生证正面照片并填写学校/专业；② 教师资格证认证（可选）：上传教师资格证照片并填写证书编号。', open: false },
      { id: 5, q: '订单状态说明', a: '待匹配：订单已发布，等待学生接单。\n已匹配：已有学生接单，等待中介确认。\n进行中：授课已开始。\n已完成：授课正常结束。\n已取消：订单已取消。', open: false },
      { id: 6, q: '如何联系中介？', a: '在"消息"页面可以查看与中介的对话记录。如果有新的沟通需求，可在订单详情页联系中介，或使用"人工咨询"功能。', open: false }
    ],

    /* 评分数据 */
    rating: {
      avg: 0,
      count: 0
    }
  },

  onLoad() {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadRating()
  },

  /* ========== FAQ 展开/收起 ========== */
  onToggleFaq(e) {
    const id = e.currentTarget.dataset.id
    const faqList = this.data.faqList.map(item => ({
      ...item,
      open: item.id === id ? !item.open : item.open
    }))
    this.setData({ faqList })
  },

  /* ========== 人工咨询 ========== */
  onContactService() {
    /* 打开客服会话 */
    wx.showModal({
      title: '人工咨询',
      content: '将跳转到客服对话页面，是否继续？',
      confirmText: '前往',
      success: (res) => {
        if (res.confirm) {
          /* 尝试打开微信客服 */
          if (wx.openCustomerServiceConversation) {
            wx.openCustomerServiceConversation({
              success: () => {},
              fail: () => {
                wx.showToast({ title: '客服功能暂不可用，请稍后重试', icon: 'none' })
              }
            })
          } else {
            wx.showModal({
              title: '联系客服',
              content: '请在微信中搜索客服小程序或通过其他渠道联系客服。',
              showCancel: false,
              confirmText: '知道了'
            })
          }
        }
      }
    })
  },

  /* ========== 评价反馈 → 跳转反馈页 ========== */
  onFeedback() {
    wx.navigateTo({ url: '/pages/feedback/feedback' })
  },

  /* ========== 加载评分 ========== */
  loadRating() {
    const app = getApp()
    const openid = app.globalData.openid || wx.getStorageSync('openid')
    if (!openid) return

    /* 从用户表读取评分数据 */
    db.collection('users')
      .where({ _openid: openid })
      .limit(1)
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          const user = res.data[0]
          this.setData({
            rating: {
              avg: user.avgRating || 0,
              count: user.ratingCount || 0
            }
          })
        }
      })
      .catch(() => {})
  },

  /* ========== 导航 ========== */
  onBack() {
    wx.navigateBack()
  }
})
