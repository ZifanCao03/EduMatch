const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

/**
 * 发送短信验证码
 * 生成6位验证码存入 sms_codes 集合（5分钟有效）
 * 正式环境需接入腾讯云短信 SMS API
 */
exports.main = async (event) => {
  const { phone } = event

  if (!phone || !/^1\d{10}$/.test(phone)) {
    return { success: false, msg: '手机号格式不正确', code: 0 }
  }

  // 检查60秒内是否已发送
  const recent = await db.collection('sms_codes')
    .where({
      phone,
      created_at: _.gte(new Date(Date.now() - 60 * 1000))
    })
    .count()

  if (recent.total > 0) {
    return { success: false, msg: '发送过于频繁，请60秒后再试', code: 0 }
  }

  // 生成6位验证码
  const code = String(Math.floor(100000 + Math.random() * 900000))

  // 5分钟过期
  const expireAt = new Date(Date.now() + 5 * 60 * 1000)

  await db.collection('sms_codes').add({
    data: {
      phone,
      code,
      expireAt,
      used: false,
      created_at: new Date()
    }
  })

  // TODO: 正式环境调用腾讯云 SMS API 发送短信
  // 开发阶段：验证码输出到云函数日志，前端 dev 模式可直接使用
  console.log(`[DEV] 手机号 ${phone} 的验证码: ${code}`)

  return {
    success: true,
    msg: '验证码已发送',
    // ⚠️ 生产环境务必删除 dev_code 字段
    dev_code: code
  }
}
