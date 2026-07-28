/**
 * 云函数 userLogin
 * 处理用户登录：获取 openid、解密手机号、在 users 集合维护用户记录
 * 首次登录 = 新增记录，再次登录 = 更新 lastLoginTime
 */
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID

  let phoneNumber = ''
  let purePhoneNumber = ''
  let countryCode = '86'

  // ---------- 解密手机号 ----------
  try {
    if (event.code) {
      // 新版 API：基础库 ≥ 2.21.2，button getPhoneNumber 回调返回 code
      const phoneRes = await cloud.openapi.phonenumber.getPhoneNumber({
        code: event.code
      })
      const info = phoneRes.phoneInfo || phoneRes || {}
      phoneNumber = info.phoneNumber || ''
      purePhoneNumber = info.purePhoneNumber || ''
      countryCode = info.countryCode || '86'
    } else if (event.cloudID) {
      // 旧版 API：cloudID 模式（向后兼容）
      const openDataRes = await cloud.getOpenData({ list: [event.cloudID] })
      if (openDataRes.list && openDataRes.list.length > 0) {
        const data = openDataRes.list[0].data
        phoneNumber = data.phoneNumber || ''
        purePhoneNumber = data.purePhoneNumber || ''
        countryCode = data.countryCode || '86'
      }
    }
  } catch (err) {
    console.error('[userLogin] 手机号解密失败:', err)
  }

  // ---------- 查询已有用户 ----------
  const userRes = await db.collection('users')
    .where({ _openid: openid })
    .get()

  // ---------- 准备用户数据 ----------
  const now = db.serverDate()
  const userData = {
    lastLoginTime: now
  }
  if (purePhoneNumber) {
    userData.phoneNumber = purePhoneNumber
  }

  if (event.nickName !== undefined) {
    userData.nickName = event.nickName
  }
  if (event.avatarUrl !== undefined) {
    userData.avatarUrl = event.avatarUrl
  }

  if (userRes.data.length > 0) {
    // ====== 老用户：更新 lastLoginTime ======
    const doc = userRes.data[0]
    await db.collection('users').doc(doc._id).update({
      data: userData
    })

    return {
      openid,
      phoneNumber: purePhoneNumber || doc.phoneNumber || '',
      isNew: false,
      userId: doc._id,
      user: {
        ...doc,
        ...userData,
        lastLoginTime: doc.lastLoginTime  // 保留原值，返回给前端用
      }
    }
  } else {
    // ====== 新用户：创建记录 ======
    const newUser = {
      _openid: openid,
      nickName: event.nickName || '',
      avatarUrl: event.avatarUrl || '',
      phoneNumber: purePhoneNumber,
      role: 'teacher',
      createTime: now,
      lastLoginTime: now
    }

    const addRes = await db.collection('users').add({ data: newUser })

    return {
      openid,
      phoneNumber: purePhoneNumber,
      isNew: true,
      userId: addRes._id,
      user: {
        ...newUser,
        _id: addRes._id
      }
    }
  }
}
