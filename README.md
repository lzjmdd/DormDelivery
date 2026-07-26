# 宿舍楼内互助取送平台安装部署说明

## 一、项目简介

本项目是基于微信小程序云开发实现的宿舍楼内互助取送平台。同一宿舍楼的用户可以发布、接取和完成取送订单，系统同时提供投诉处理、订单消息、贡献值与发单次数结算、楼栋管理员管理和超级管理员管理功能。

本说明面向具备 Node.js、npm、微信开发者工具和 CloudBase 基本使用经验的开发人员。

## 二、技术架构

- 前端框架：uni-app、Vue 3
- 状态管理：Pinia
- 运行平台：微信小程序
- 后端服务：Node.js 云函数
- 身份认证：微信 OpenID
- 数据存储：CloudBase 云数据库
- 文件存储：CloudBase 云存储

## 三、主要目录

```text
miniapp/                               小程序前端源码
cloudfunctions/api/                    主要业务云函数
cloudfunctions/initDormData/           宿舍楼和房间初始化云函数
cloudfunctions/scheduledMaintenance/   待接订单过期维护任务
cloudfunctions/weeklyQuotaMaintenance/ 每周贡献值与发单次数结算任务
docs/                                  数据库、索引和部署配置说明
project.config.json                    微信开发者工具项目配置
```

仓库不包含 `node_modules`、前端构建产物、数据库业务数据、真实 AppID、真实 CloudBase 环境 ID 或任何密钥。

## 四、环境要求

- Node.js 18 或更高版本
- npm
- 微信开发者工具
- 可用的微信小程序 AppID
- 已开通的 CloudBase 云开发环境
- 当前开发者具有该小程序和云环境的开发权限

项目不需要 AppSecret、SecretId 或 SecretKey，不要把这些信息写入代码。

## 五、项目配置

### 1. 微信小程序 AppID

将 `YOUR_MINIPROGRAM_APP_ID` 替换为自己的真实 AppID，三个位置必须保持一致：

```text
project.config.json
miniapp/src/manifest.json
miniapp/scripts/write-mp-project-config.cjs
```

构建脚本会生成构建目录中的 `project.config.json`。如果只修改根配置而未修改构建脚本，重新构建后仍会写回占位符。

### 2. CloudBase 环境 ID

修改：

```text
miniapp/src/config/cloudbase.js
```

将：

```js
export const CLOUDBASE_ENV_ID = 'YOUR_CLOUDBASE_ENV_ID';
```

替换为实际环境 ID。前端环境 ID只在该文件中维护，云函数继续使用 `cloud.DYNAMIC_CURRENT_ENV`，不需要写死环境 ID。

## 六、安装依赖与构建前端

在仓库根目录执行：

```powershell
cd miniapp
npm.cmd install
npm.cmd run build:mp-weixin
```

构建成功后生成：

```text
miniapp/dist/build/mp-weixin
```

每次构建前，项目脚本会先清理上一次构建目录，避免无效页面和路由残留。

## 七、导入微信开发者工具

1. 打开微信开发者工具，选择“导入项目”。
2. 导入目录选择仓库根目录，不是 `miniapp/src`。
3. `project.config.json` 已设置：

```text
miniprogramRoot = miniapp/dist/build/mp-weixin/
cloudfunctionRoot = cloudfunctions/
```

4. 确认微信开发者工具显示的 AppID 正确。
5. 确认当前项目绑定的 CloudBase 环境与 `cloudbase.js` 一致。
6. 点击“编译”。

如果提示找不到小程序目录，请先执行前端构建。

## 八、数据库与云存储准备

数据库集合、权限和索引必须在 CloudBase 控制台手动创建，详细清单见：

[CloudBase 部署与索引配置](docs/CloudBase部署与索引配置.md)

所有业务集合均由云函数访问，小程序客户端不直接读写云数据库。集合字段不需要手工创建，云函数首次写入时会自动生成。

全新环境执行 `initDormData` 后只会得到宿舍楼和房间基础数据，不会带入原环境的用户、订单、投诉、消息或操作记录。其他业务数据会在实际使用过程中由云函数创建。

项目使用云存储保存：

- 订单图片
- 投诉证据图片
- 订单附件
- 订单聊天图片

数据库只保存 `cloud://` 开头的 fileID 和必要元数据，不保存图片或附件二进制。

## 九、部署云函数

### 1. 部署 api

在微信开发者工具中右键：

```text
cloudfunctions/api
```

选择：

```text
上传并部署：云端安装依赖
```

如果云端已经存在 `api`，应执行上传部署，不要再次创建同名函数。

### 2. 初始化宿舍数据

先在 `initDormData` 云函数的环境变量中临时设置：

```text
DORM_SEED_TOKEN=自行生成的随机临时令牌
```

部署：

```text
cloudfunctions/initDormData
```

选择“上传并部署：云端安装依赖”，然后在云端测试中执行：

```json
{
  "confirmReset": true,
  "seedToken": "与环境变量一致的临时令牌"
}
```

成功后删除或更换 `DORM_SEED_TOKEN`。

> **注意：** `initDormData` 会删除并重建 `dormBuildings` 和 `dormRooms` 中的宿舍基础数据。它只应在首次部署或确认需要重置宿舍数据时执行，正式环境已有宿舍数据时不要重复运行。

### 3. 部署 scheduledMaintenance

右键：

```text
cloudfunctions/scheduledMaintenance
```

依次执行：

```text
上传并部署：云端安装依赖
上传触发器
```

正式触发器名称和周期：

```text
maintenance-every-10-minutes
0 */10 * * * * *
```

该任务处理超过12小时仍未接取的订单，并执行完成订单的定时维护。

### 4. 部署 weeklyQuotaMaintenance

右键：

```text
cloudfunctions/weeklyQuotaMaintenance
```

依次执行：

```text
上传并部署：云端安装依赖
上传触发器
```

正式触发器：

```text
weekly-quota-monday-midnight
0 0 0 * * MON *
```

该任务每周一按北京时间周边界统一结算新策略订单的贡献值，再根据结算后的贡献值发放新一周发单次数。上传后应在 CloudBase 控制台确认触发器已启用，并核对控制台显示的时区。

## 十、首次用户与超级管理员

1. 使用微信开发者工具或真机首次登录。
2. `auth.login` 会根据 OpenID 自动创建 `users` 文档。
3. 普通用户完善姓名、8位学号和宿舍资料。
4. 首次部署时，需要在 CloudBase 控制台将一个受控测试账号的 `role` 手动改为：

```text
SUPER_ADMIN
```

5. 保持其 `accountStatus` 为：

```text
ACTIVE
```

6. 重新进入小程序后，即可在超级管理端任命或取消楼栋管理员。

后续角色和账号状态应通过超级管理端操作，不要长期依赖数据库手工修改。

## 十一、运行检查

完成以下事项后即可运行：

- AppID 已替换且三个位置一致
- CloudBase 环境 ID 已替换
- 前端依赖安装和构建成功
- 数据库集合和索引已创建
- 集合权限已设置
- `api` 已部署
- `initDormData` 已部署并仅执行一次初始化
- `scheduledMaintenance` 已部署且触发器已上传
- `weeklyQuotaMaintenance` 已部署且触发器已上传
- 微信开发者工具导入仓库根目录

## 十二、更新部署

前端修改后：

```powershell
cd miniapp
npm.cmd run build:mp-weixin
```

然后在微信开发者工具重新编译或上传小程序版本。

`cloudfunctions/api` 修改后，重新执行“上传并部署：云端安装依赖”。

定时云函数代码修改后，重新部署对应云函数。只有 `config.json` 中的触发器发生修改时，才需要重新上传该触发器。

## 十三、常见问题

### 1. 页面未显示最新内容

重新执行前端构建，并在微信开发者工具中清除编译缓存后重新编译。

### 2. 云函数修改没有生效

确认修改后的函数已经重新上传并部署。云端已存在同名函数时选择更新部署，不要重复创建。

### 3. 查询提示缺少索引

进入 CloudBase 数据库的索引管理，按照数据库配置文档检查字段顺序、排序方向和唯一属性。

### 4. 唯一索引提示 DuplicateKey

已有记录可能缺少索引字段，CloudBase 会把多个缺失值视为重复的 `null`。先备份并补齐记录，再创建唯一索引，不要直接删除业务数据。

### 5. 小程序无法调用云函数

检查 AppID、CloudBase 环境 ID、云函数名称、云函数部署状态和当前开发者权限。

### 6. 定时任务没有执行

确认云函数已经部署，并且对应触发器已单独上传、启用，时区与目标时间一致。

### 7. 修改用户角色后页面没有更新

等待小程序自动刷新身份，或退出后重新进入；开发者工具仍未更新时清除缓存并重新编译。
